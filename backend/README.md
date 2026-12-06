# 云端轨迹图与视频存储

页面继续使用现有 Supabase 项目、管理员账号与私有 `journal-media` 存储桶。已有图文不需要迁移；数据库的 `images` 字段现在保存有序的图片和视频路径，时间点仍兼容原来的 `[view:timeline]` 标记。

## 已有云端站点升级

在当前项目的 Supabase SQL Editor 中执行 [upgrade-video-storage.sql](./upgrade-video-storage.sql)。脚本可重复执行，仅把存储桶上限设为 50MB 并允许 MP4/WebM，不删除任何内容，不改变私有访问权限。项目级文件大小上限也需至少为 50MB。已有的公开附件读取策略通过 `images` 数组判断引用关系，因此视频沿用相同的发布/草稿权限。

全新项目使用 [schema.sql](./schema.sql) 完整初始化，再按原有方式把站长的不可变用户 ID 加入 `site_admins`。不要把服务端密钥放进网页；现有网页使用的 publishable key 依赖行级权限保护。

## 构建发布

`npm run build:cloud` 从 `public/` 生成 `static-site/` 的网页、脚本和样式，保留已有 `posts.json`、`repository-posts.json` 和所有图片视频。构建不会自动执行数据库升级、上传内容或部署。

如确实需要为已有公开快照生成一次性内容导入 SQL，可用 `node build-cloud.mjs --content-sql=work/cloud-content.sql`。正常构建不会生成或覆盖这份文件。

本地 Node 服务的纯静态导出仍使用 `npm run export`；它会导出当前本地数据库中已发布的图文和视频，不导出草稿或管理接口。可用 `--output=路径` 指定导出目录，`--data-dir=路径` 指定本地数据目录，避免覆盖另一个站点的快照。

## 媒体限制

- 最多 30 个附件，图片与视频合计，支持排序和移除；封面使用其中第一张图片。
- JPG、PNG、WebP 每张最大 8MB；MP4、WebM 每段最大 50MB。
- 推荐 H.264 编码的 MP4。浏览器不能播放的编码需先转换；网站不转码，不自动播放视频。
- 文件上传成功后，还需要保存草稿或发布记录才会关联到时间点。未关联的上传不会自动删除，以免误删仍在使用的文件。
