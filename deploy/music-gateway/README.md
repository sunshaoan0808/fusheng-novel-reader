# Fusheng Music Gateway

HK 服务器（`10.7.0.3`）上的背景音乐网关：对 `@neteasecloudmusicapienhanced/api` 做白名单封装，App 通过
`https://fusheng.claw.ssan.me/__music/` 调用。

## 布局

- `server.js`：对外网关（127.0.0.1:8795），token 鉴权、限流、字段归一化、Cookie 只在服务器
- `api-start.js`：本地上游（127.0.0.1:8796），跳过 `app.js` 的 generateConfig/版本检查
- 依赖：`@neteasecloudmusicapienhanced/api@4.41.1`（MIT，见 `package.json`）
- 会话：`/opt/music-gateway/.session/session.json`（目录 700 / 文件 600，永不返回客户端）

## 部署（systemd）

```bash
# 代码与依赖
rsync -a --exclude '.session' ./ root@main:/opt/music-gateway/
ssh main 'cd /opt/music-gateway && npm install --omit=dev --ignore-scripts'

# token（只存在服务器 600 文件，不进仓库）
ssh main 'cd /opt/music-gateway && [ -f music.env ] || { echo "MUSIC_TOKEN=$(openssl rand -hex 24)" > music.env; chmod 600 music.env; }'

# 单元：netease-api.service -> api-start.js (8796)
#       music-gateway.service -> server.js (8795, EnvironmentFile=music.env)
```

openresty（`/opt/1panel/apps/openresty/openresty/conf/conf.d/fusheng.claw.ssan.me.conf`）加：

```nginx
location ^~ /__music/ {
    proxy_pass http://127.0.0.1:8795/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_buffering off;
}
```

## 接口

- `GET /health`
- `GET /search?q=&type=song|playlist&offset=&limit=`
- `GET /discover`
- `GET /resolve-playlist?input=`
- `GET /playlist?id=&offset=&limit=`
- `GET /song?id=`（使用 legacy `/song/url`；`/song/url/v1` 在该主机上返回模块级 404）
- `GET /lyrics?id=`
- `GET /account`；`POST /login/qr`；`POST /login/check`；`POST /logout`

公开读取接口游客可用（按 IP 限流 180 次/分）；二维码登录（`/login/qr`、`/login/check`）
可无 token 调用，方便 App 直接扫码；登出/account refresh 仍需
`X-FS-Music-Token` 头（值在服务器 `/opt/music-gateway/music.env`）。App 面板设置里可填 token。
