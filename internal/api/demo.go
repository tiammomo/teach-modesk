package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
)

type object = map[string]any

type order struct {
	Number   string  `json:"order_no"`
	Customer string  `json:"customer"`
	City     string  `json:"city"`
	Amount   float64 `json:"amount"`
	Status   string  `json:"status"`
	Channel  string  `json:"channel"`
}

var orders = []order{
	{"MO20261208108", "林知夏", "杭州", 599, "completed", "微信小程序"},
	{"MO20261208109", "周屿", "上海", 1299, "shipping", "天猫"},
	{"MO20261208110", "何雨辰", "南京", 247.9, "completed", "京东"},
	{"MO20261208111", "陈之遥", "北京", 86, "pending", "微信小程序"},
	{"MO20261208112", "孟青", "成都", 128.8, "completed", "天猫"},
}

func readDemo(w http.ResponseWriter, r *http.Request) (object, error) {
	const limit = 65536
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		return nil, err
	}
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media == "application/x-www-form-urlencoded" {
		fields, err := url.ParseQuery(string(raw))
		if err != nil {
			return nil, err
		}
		data := make(object, len(fields))
		for key, entries := range fields {
			if len(entries) == 1 {
				data[key] = entries[0]
			} else {
				data[key] = entries
			}
		}
		return data, nil
	}
	// Preserve high-precision amounts and identifiers when echoing sample requests.
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var data object
	if !json.Valid(raw) || decoder.Decode(&data) != nil || data == nil {
		return nil, errors.New("需要 JSON 对象")
	}
	return data, nil
}

// Demo implements a standalone order service. Mutation responses are simulated
// and do not persist. Request headers/cookies are never copied into the result.
func (*Service) Demo(w http.ResponseWriter, r *http.Request) {
	reply := func(status int, payload any) {
		var body bytes.Buffer
		enc := json.NewEncoder(&body)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(payload); err != nil {
			http.Error(w, "无法编码示例结果。", 500)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Service", "ApiDesk Demo")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(status)
		_, _ = w.Write(bytes.TrimSuffix(body.Bytes(), []byte("\n")))
	}
	route := r.Method + " " + r.URL.Path
	switch route {
	case "GET /demo/v1/orders":
		query := r.URL.Query()
		limit := 10
		if query.Has("limit") {
			var err error
			limit, err = strconv.Atoi(query.Get("limit"))
			if err != nil || limit < 1 || limit > 100 {
				reply(400, object{"error": "limit 取值为 1 至 100"})
				return
			}
		}
		status := query.Get("status")
		data := make([]order, 0, len(orders))
		for _, item := range orders {
			if status == "" || status == item.Status {
				data = append(data, item)
			}
		}
		reply(200, object{"code": 0, "message": "success", "data": data[:min(len(data), limit)], "total": len(data)})
		return
	case "GET /demo/v1/customers":
		data := make([]object, len(orders))
		for i, o := range orders {
			data[i] = object{"id": 1001 + i, "name": o.Customer, "city": o.City}
		}
		reply(200, object{"data": data})
		return
	case "GET /demo/v1/health":
		reply(200, object{"service": "ApiDesk Demo", "healthy": true})
		return
	case "GET /demo/v1/products":
		reply(200, object{"data": []object{{"id": "P101", "name": "晨雾机械键盘", "price": 599}, {"id": "P102", "name": "山谷手冲壶", "price": 268.5}}})
		return
	}
	var selected *order
	for i, item := range orders {
		if r.URL.Path == "/demo/v1/orders/"+item.Number {
			selected = &orders[i]
			break
		}
	}
	switch {
	case selected != nil && r.Method == "GET":
		reply(200, object{"data": selected})
	case selected != nil && r.Method == "DELETE":
		reply(200, object{"deleted": selected.Number, "simulated": true})
	case selected != nil && r.Method == "PATCH" || route == "POST /demo/v1/orders" || route == "POST /demo/v1/products":
		fields, err := readDemo(w, r)
		if err != nil {
			reply(400, object{"error": "请提交 64 KiB 以内的 JSON 对象或 URL 编码表单"})
			return
		}
		code := 201
		data := object{}
		if selected != nil {
			code = 200
			data = object{"order_no": selected.Number, "customer": selected.Customer, "city": selected.City, "amount": selected.Amount, "status": selected.Status, "channel": selected.Channel}
		}
		for key, value := range fields {
			data[key] = value
		}
		reply(code, object{"data": data, "simulated": true})
	default:
		reply(404, object{"error": "未找到示例接口，请检查路径和方法"})
	}
}
