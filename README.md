# AI 创客家文档收集台

可部署到 GitHub Pages 的静态管理工具。登录、权限、文档元数据和 Word 文件由 Supabase 托管；浏览器端只使用公开的 anon key，管理员权限由服务端 RLS 校验。

## 1. 配置 Supabase

1. 新建 Supabase 项目，在 **SQL Editor** 中执行 [`supabase.sql`](./supabase.sql)。
2. 在 **Authentication → Users** 中创建管理员邮箱和密码。
3. 打开该用户，在 **App Metadata** 中加入：

   ```json
   { "role": "admin" }
   ```

   必须放在 App Metadata，不要放在用户可修改的 User Metadata。
4. 在 **Project Settings → API** 复制 Project URL 与 anon public key，填入 [`config.js`](./config.js)。不要使用 `service_role` key。

## 2. 本地预览

不要直接双击 HTML 文件。可在项目根目录运行：

```powershell
npx serve document-collector
```

然后打开终端显示的本地地址。

## 3. 部署到 GitHub Pages

仓库内已提供 `.github/workflows/deploy-document-collector.yml`：推送到 `main` 后自动发布 `document-collector` 目录。

首次使用时，在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。发布地址通常为：

`https://你的用户名.github.io/仓库名/`

## 安全说明

- GitHub Pages 只负责静态页面，不保存密码或文件。
- `config.js` 中的 anon key 是浏览器公开密钥，安全边界是 `supabase.sql` 中的 RLS 策略。
- 文档存储桶为私有；下载时只生成 60 秒有效的临时链接。
- 当前限制为 `.doc/.docx` 且单文件不超过 20 MB。
