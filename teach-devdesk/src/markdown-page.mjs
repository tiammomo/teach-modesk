// Only the result from textExtra('markdown') belongs in this template.
export function markdownPage(body) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DevDesk · Markdown</title>
<style>
body { margin:36px auto; max-width:760px; padding:0 24px; font:16px/1.8 system-ui,sans-serif; color:#242c3b; overflow-wrap:anywhere; }
h1,h2 { line-height:1.4; }
table { border-collapse:collapse; }
th,td { padding:6px 14px; border:1px solid #cdd4dd; }
th,code,pre { background:#edf2f8; }
code,pre { padding:2px 5px; border-radius:4px; }
pre { padding:12px; overflow:auto; }
blockquote { color:#505971; border-left:4px solid #8050c8; margin-left:0; padding-left:14px; }
.md-link { color:#215dba; }
.md-image { color:#555d70; }
</style>
</head>
<body>
${body}
</body></html>`
}
