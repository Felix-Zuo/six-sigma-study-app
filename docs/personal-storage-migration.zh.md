# FLY view 个人空间存储

2026 年 12 月 3 日，个人空间改用独立 Neon Free 组织内的 PostgreSQL，区域为新加坡。保留原手机配对和网站地址。安装包有独立的私有下载通道，不消耗学习数据库的容量或计算额度。收费与额度以供应商页面为准。

| 方案 | 核对的免费条件 | 对这款应用的影响 |
| --- | --- | --- |
| Neon PostgreSQL | 每个项目每月 100 CU 小时，1 GB 数据库存储，空闲时休眠。无需信用卡，免费方案没有试用截止日期。 | 支持原子写入、事务和标准 PostgreSQL 导出。个人学习的短时访问适合休眠模式，首个请求可能较慢。[Neon 价格](https://neon.com/pricing) |
| Cloudflare D1 | 每天 500 万行读取、10 万行写入，免费账户共 5 GB。 | 行级额度按天恢复，适合小库。需要额外维护 Worker 或远程查询接口，以及数据库访问凭据。[D1 计价](https://developers.cloudflare.com/d1/platform/pricing/) |
| Turso | 免费计划列出 5 GB、每月 5 亿行读取及 1,000 万行写入。 | SQLite 数据便携，容量宽裕，同样需要适配服务端事务和分页。[Turso 价格](https://turso.tech/pricing) |
| Supabase | 500 MB 数据库、1 GB 文件存储；免费项目闲置一周可能暂停。 | PostgreSQL 适合业务，需要考虑放下学习一段时间后的唤醒体验。[Supabase 价格](https://supabase.com/pricing) |
| Upstash Redis | 250 MB，月度 50 万条命令、10 GB 带宽。 | 实现轻，但全库迁移、版本核对和跨对象写入需要额外设计。[Upstash 价格](https://upstash.com/pricing/redis) |
| Cloudflare R2 | 标准存储免费用量按月计算，含 10 GB 存储及一定数量的读写操作。 | 适合安装包和大文件。小记录的查询、版本条件与索引管理仍落在应用上。[R2 计价](https://developers.cloudflare.com/r2/pricing/) |

### 本次迁移与恢复

旧空间仍保留。迁移工具先读取旧对象清单，逐份比对文件长度及原存储的内容 ETag，再在一个事务中写入 JSON。已知存在、暂未取得正文的对象保留占位；后续取回原件时，可补入通过校验的内容。再次导入时会保留线上已有的后续修改。

导入工具为 `node scripts/migrate-private-json.mjs <原对象清单> <已校验的私有目录> <私有连接配置>`。目录和凭据放在源码库之外。安装包独立归档。运营者可用 PostgreSQL 标准备份工具备份 `fly_view_private`，个人设备仍可在「我的」导出学习备份。

`node scripts/backup-personal-postgres.mjs --help` 列出加密备份、隔离恢复校验和标准 PostgreSQL 导入文件三个入口。密钥和密文分别保存在源码库外，备份会包含明确标记为未知的旧记录。恢复到已有同名架构会停止，以保护现有数据。

如果旧设备还保留缺失日期的活动快照，更新后会使用原配对自动补送。只有在旧库里确定缺失的设备日期才会被请求。找不到的日期继续保持未知。

免费套餐都有额度。此项目把数据库固定为 0.25 CU，空闲后休眠。可以从 Neon 项目的用量面板查看本月计算和存储。供应商的价格条款与免费政策可能调整，迁移能力和独立备份是保留长期选择权的措施。
