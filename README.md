# weknora-local

本地定制版 [WeKnora](https://github.com/Tencent/WeKnora) 源码与部署文件。

上游版本见 `backend-source` 中的版本记录。本仓库用于保存本地改动，不含运行密钥和知识库数据。

## 启动

在本目录执行 `启动.ps1`，或：

```powershell
docker compose --env-file .private/deployment.env -f compose.yml up -d
```

需要先自行准备 `.private/deployment.env`（此目录不会进入仓库）。不要在未指定该文件的情况下直接启动，否则数据库密码会被清空。

页面默认：http://127.0.0.1:18181

## 本仓库包含什么

- `backend-source/`、`frontend-source/`：前后端源码
- `compose.yml`、`feature-services.yml`：编排文件（密码只引用环境变量）
- `启动.ps1`、`构建页面.ps1`、`部署说明.md`

密钥、`.private`、运行数据和知识库内容都不在本仓库中。
