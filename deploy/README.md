# 星罗棋 · 云端部署包

这三个文件就是完整服务：

| 文件 | 作用 |
|---|---|
| `xingluoqi.html` | 游戏本体（界面 + 规则引擎 + 联机客户端） |
| `xingluoqi-server.js` | 联机服务器（零依赖，只需 Node 18+） |
| `package.json` | 启动脚本 `npm start` |

部署后得到一个固定网址，例如 `https://xingluoqi.onrender.com`，**手机和朋友随时打开都能玩，不用开电脑**。

---

## 一、Render 部署（免费，不需要信用卡）

### 1. 把文件放到 GitHub

1. 注册 / 登录 <https://github.com>
2. 右上角 **+** → **New repository** → 名字填 `xingluoqi` → **Create repository**
3. 在新仓库页面点 **uploading an existing file**
4. 把这 3 个文件（`xingluoqi.html`、`xingluoqi-server.js`、`package.json`）拖进去 → **Commit changes**

### 2. 在 Render 建服务

1. 注册 / 登录 <https://render.com>（可以直接用 GitHub 账号登录）
2. 点 **New +** → **Web Service**
3. 选择刚建的 `xingluoqi` 仓库 → **Connect**
4. 填写：
   - **Name**：`xingluoqi`（决定网址前缀）
   - **Region**：随便选（Singapore 离国内较近）
   - **Runtime**：`Node`
   - **Build Command**：留空
   - **Start Command**：`npm start`
   - **Instance Type**：`Free`
5. 点 **Create Web Service**，等 1～2 分钟

完成后页面顶部会显示网址，形如：

```
https://xingluoqi.onrender.com
```

这就是永久地址。

---

## 二、使用

1. 打开网址 → 点「联机 → 创建房间」
2. 复制弹窗里带 `?room=XXXX` 的链接，发给朋友
3. 朋友打开链接自动进房间，你执圈先手

---

## 三、免费套餐注意事项

- **会休眠**：15 分钟没人访问会进入休眠，下次打开需要等 **30～60 秒**（页面转圈属于正常，耐心等一下）
- **房间在内存里**：服务器重启或休眠后房间清空，重新建房即可（棋局本身不保存）
- 免费额度足够两个人玩，不需要绑卡

---

## 四、本地运行（调试用）

```bash
node xingluoqi-server.js
# 或
npm start
```

默认 8787 端口，可用 `PORT=9000` 改。

---

## 五、其他平台

同一个包可以直接放上去，启动命令都是 `node xingluoqi-server.js`：

- **Railway** <https://railway.app>（免费额度，不休眠）
- **Zeabur** <https://zeabur.com>（国内访问较快）
- **Fly.io**（需要绑卡）
- **Deno Deploy**（需要把 server 改写成 Deno 版本）

---

## 六、常见问题

| 现象 | 说明 |
|---|---|
| 第一次打开转圈很久 | 免费实例在冷启动，等 30～60 秒 |
| 房间号提示不存在 | 服务器重启过，房间已清空，重新建房 |
| 对方说进不去 | 确认发的是带 `?room=` 的完整链接 |
| 想换网址前缀 | Render 里改 Name，或删除重建 |
