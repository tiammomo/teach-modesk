package broker

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

var (
	notFound     = errors.New("此项已过期或不存在，请刷新列表。")
	missingRoute = errors.New("管理接口未找到，请检查服务类型、端口和虚拟主机。")
)

// Fixed GET endpoints only. Ignore proxy settings, reject redirects and
// project only known metadata fields. Never pull or acknowledge messages.
func (q request) get(ctx context.Context, path string, target any) error {
	scheme := "http"
	if q.TLS {
		scheme = "https"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, scheme+"://"+q.address()+path, nil)
	if err != nil {
		return invalid
	}
	if q.User != "" {
		req.SetBasicAuth(q.User, q.Password)
	}
	req.Header.Set("Accept", "application/json")
	if q.Engine == "kafka" {
		req.Header.Set("Accept", "application/vnd.kafka.v2+json")
	}
	transport := &http.Transport{
		DialContext: q.dial, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12},
		TLSHandshakeTimeout: 4 * time.Second, DisableCompression: true,
		DisableKeepAlives: true, MaxResponseHeaderBytes: 32 << 10,
	}
	// RoundTrip does not follow redirects.
	res, err := transport.RoundTrip(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 200:
	case 401, 403:
		return denied
	case 404:
		if q.Action == "detail" {
			return notFound
		}
		return missingRoute
	default:
		return unavailable
	}
	if res.ContentLength > maxReply {
		return tooLarge
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxReply+1))
	if err != nil {
		return err
	}
	if len(data) > maxReply {
		return tooLarge
	}
	if json.Unmarshal(data, target) != nil {
		return malformed
	}
	return nil
}

func num(n *int64) string {
	if n == nil {
		return "—"
	}
	return strconv.FormatInt(*n, 10)
}

type rabbitQueue struct {
	Name      string `json:"name"`
	State     string `json:"state"`
	Type      string `json:"type"`
	Node      string `json:"node"`
	Ready     *int64 `json:"messages_ready"`
	Pending   *int64 `json:"messages_unacknowledged"`
	Consumers *int64 `json:"consumers"`
	Messages  *int64 `json:"messages"`
}

func (q request) rabbit(ctx context.Context, out *result, page int) error {
	vhost := q.Vhost
	if vhost == "" {
		vhost = "/"
	}
	path := "/api/queues/" + url.PathEscape(vhost)
	columns := "?columns=name,state,type,node,messages,messages_ready,messages_unacknowledged,consumers"
	if q.Action == "detail" {
		var info rabbitQueue
		if err := q.get(ctx, path+"/"+url.PathEscape(q.Key)+columns, &info); err != nil {
			return err
		}
		if info.Name != q.Key {
			return malformed
		}
		out.Metrics = []metric{{"待消费", num(info.Ready)}, {"未确认", num(info.Pending)}, {"消费者", num(info.Consumers)}}
		out.Columns = []string{"属性", "值"}
		out.Rows = [][]string{{"状态", info.State}, {"类型", info.Type}, {"消息总数", num(info.Messages)}, {"节点", info.Node}, {"虚拟主机", vhost}}
		return nil
	}
	var list struct {
		Items []rabbitQueue `json:"items"`
		Pages *int          `json:"page_count"`
		Count *int          `json:"filtered_count"`
	}
	path += columns + "&pagination=true&page_size=" + strconv.Itoa(pageSize) + "&page=" + strconv.Itoa(page)
	if q.Match != "" {
		path += "&use_regex=false&name=" + url.QueryEscape(q.Match)
	}
	if err := q.get(ctx, path, &list); err != nil {
		return err
	}
	if list.Items == nil || list.Pages == nil || len(list.Items) > pageSize {
		return malformed
	}
	out.Total = list.Count
	if page < *list.Pages {
		out.Cursor = strconv.Itoa(page + 1)
	}
	for _, queue := range list.Items {
		if queue.Name == "" || len(queue.Name) > 2048 {
			return malformed
		}
		out.Items = append(out.Items, item{queue.Name, "待消费 " + num(queue.Ready) + " · 未确认 " + num(queue.Pending)})
	}
	return nil
}

func (q request) queue(ctx context.Context, out *result) error {
	page := 1
	if q.Cursor != "" {
		page, _ = strconv.Atoi(q.Cursor)
		if page < 1 || page > 1_000_000 {
			return invalid
		}
	}
	if q.Engine == "rabbitmq" {
		return q.rabbit(ctx, out, page)
	}
	var topics []string
	if q.Engine == "kafka" {
		if q.Action == "detail" {
			return q.kafkaTopic(ctx, out)
		}
		if err := q.get(ctx, "/topics", &topics); err != nil {
			return err
		}
	} else {
		if q.Action == "detail" {
			return q.rocketTopic(ctx, out)
		}
		var list struct {
			Data struct {
				Topics []string `json:"topicList"`
			} `json:"data"`
		}
		if err := q.get(ctx, "/topic/list.query?skipSysProcess=true", &list); err != nil {
			return err
		}
		topics = list.Data.Topics
	}
	if topics == nil {
		return malformed
	}
	if len(topics) > 50_000 {
		return tooLarge
	}
	filtered := topics[:0]
	match := strings.ToLower(q.Match)
	for _, name := range topics {
		if name == "" || len(name) > 2048 || name == "." || name == ".." {
			return malformed
		}
		if strings.Contains(strings.ToLower(name), match) {
			filtered = append(filtered, name)
		}
	}
	slices.Sort(filtered)
	total := len(filtered)
	out.Total = &total
	start := min((page-1)*pageSize, total)
	end := min(start+pageSize, total)
	if end < total {
		out.Cursor = strconv.Itoa(page + 1)
	}
	for _, name := range filtered[start:end] {
		out.Items = append(out.Items, item{Name: name})
	}
	return nil
}

func (q request) kafkaTopic(ctx context.Context, out *result) error {
	var partitions []struct {
		ID       *int64 `json:"partition"`
		Leader   *int64 `json:"leader"`
		Replicas []struct {
			InSync *bool `json:"in_sync"`
		} `json:"replicas"`
	}
	if err := q.get(ctx, "/topics/"+url.PathEscape(q.Key)+"/partitions", &partitions); err != nil {
		return err
	}
	if partitions == nil {
		return malformed
	}
	out.Columns = []string{"分区", "Leader", "副本数", "已同步"}
	leaders, replicas, synced := 0, 0, 0
	for i, part := range partitions {
		if part.ID == nil || part.Leader == nil || part.Replicas == nil {
			return malformed
		}
		if *part.Leader < 0 {
			leaders++
		}
		ready := 0
		for _, replica := range part.Replicas {
			if replica.InSync == nil {
				return malformed
			}
			if *replica.InSync {
				ready++
			}
		}
		replicas += len(part.Replicas)
		synced += ready
		if i < 250 {
			out.Rows = append(out.Rows, []string{num(part.ID), num(part.Leader), strconv.Itoa(len(part.Replicas)), strconv.Itoa(ready)})
		}
	}
	out.Metrics = []metric{{"分区数", strconv.Itoa(len(partitions))}, {"未同步副本", strconv.Itoa(replicas - synced)}, {"无 Leader", strconv.Itoa(leaders)}}
	if len(partitions) > 250 {
		out.Note = "指标覆盖全部分区，表格仅列前 250 行。"
	}
	return nil
}

func (q request) rocketTopic(ctx context.Context, out *result) error {
	var response struct {
		Data struct {
			Queues []struct {
				Broker string `json:"brokerName"`
				Read   *int   `json:"readQueueNums"`
				Write  *int   `json:"writeQueueNums"`
			} `json:"queueDatas"`
		} `json:"data"`
	}
	if err := q.get(ctx, "/topic/route.query?topic="+url.QueryEscape(q.Key), &response); err != nil {
		return err
	}
	queues := response.Data.Queues
	if queues == nil {
		return malformed
	}
	out.Columns = []string{"Broker", "读队列", "写队列"}
	reads, writes := 0, 0
	for i, broker := range queues {
		if broker.Broker == "" || len(broker.Broker) > 512 || broker.Read == nil || broker.Write == nil ||
			*broker.Read < 0 || *broker.Write < 0 || *broker.Read > 1_000_000 || *broker.Write > 1_000_000 {
			return malformed
		}
		reads += *broker.Read
		writes += *broker.Write
		if i < 250 {
			out.Rows = append(out.Rows, []string{broker.Broker, strconv.Itoa(*broker.Read), strconv.Itoa(*broker.Write)})
		}
	}
	out.Metrics = []metric{{"Broker 数", strconv.Itoa(len(queues))}, {"读队列", strconv.Itoa(reads)}, {"写队列", strconv.Itoa(writes)}}
	if len(queues) > 250 {
		out.Note = "指标覆盖全部 Broker，表格仅列前 250 行。"
	}
	return nil
}
