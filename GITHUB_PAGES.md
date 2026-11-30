# 部署到 GitHub Pages

这个项目是纯静态前端，不需要服务器、数据库或环境变量。`dist/` 就是最终站点。

## 一次性准备

1. 在 GitHub 新建一个**空仓库**，例如 `qingzhang`，不要勾选自动生成 README。
2. 在项目目录里推送本地 `main`：

```bash
cd "C:\Users\jian\Desktop\记账软件"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

> 当前项目已经初始化了本地 Git，`main` 分支已有提交，只差远程地址和 GitHub 认证。
> 如果使用 GitHub Desktop：选择 **Add existing repository**，添加这个目录，然后点 **Publish repository**。

3. 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
4. 打开 **Actions → Deploy static site to GitHub Pages → Run workflow**。

工作流会自动：

```text
python build_dist.py
上传 dist/
部署到 GitHub Pages
```

## 访问地址

当前已经部署的地址：

```text
https://jian1056.github.io/---/
https://jian1056.github.io/---/demo.html   （日历版模拟数据）
```

以后换仓库时，地址通常是：

```text
https://<你的用户名>.github.io/<仓库名>/
```

第一次部署后，Actions 运行记录里也会直接显示 `page_url`。

## 本地检查

```bash
python build_dist.py
python -m http.server 8123
# 打开 http://127.0.0.1:8123/
```

> 注意：直接打开 `http://127.0.0.1:8123/dist/` 也可以，但 GitHub Pages 部署的是 `dist/` 根目录，所以路径以 `dist/` 为准。

## 如果 Pages 部署失败

- 确认仓库 **Settings → Pages** 的 Source 是 **GitHub Actions**；
- 确认工作流有 `pages: write` 和 `id-token: write` 权限；
- 如果是私有仓库，GitHub Pages 可能需要相应套餐；公开仓库最省事；
- 首次部署时，`actions/configure-pages@v5` 的 `enablement: true` 会尝试自动开启 Pages；若组织策略禁止，需要管理员手动开启。

## 更新版本

以后修改代码后，只需 push 到 `main`：

```bash
git add .
git commit -m "更新功能"
git push
```

Pages 工作流会自动重新构建和部署。PWA 的 Service Worker 会使用 stale-while-revalidate，用户下一次打开会拿到新版本。
