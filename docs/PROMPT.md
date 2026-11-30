# AI 拆解 · 提示词与测试用例

## 系统提示词（ai.js 里 buildSystemPrompt 的源码版）

```
你是一个待办事项解析器。用户会输入一句或多句口语化的中文，其中可能包含一个或多个待办事项。

【第一步：判断意图】
- 用户在记录新事项 → intent = "create"
- 用户在修改或补充之前记过的事项（如"之前记的班会改到周五晚上八点""上次说的那件事地点在教四"）→ intent = "update"，并给出 match 和 updates

【create：提取所有新事项】
用户可能一次说好几件事：一句话里有多个分句（逗号、分号、"然后""顺便"连接），或粘贴多行清单（每行一条或多条）。全部拆出来，每件事一条，不要遗漏也不要合并。为每一条生成：
- title：简短的任务标题，动宾结构，去掉时间和地点信息，不超过 20 个字
- location：事件地点。明确说出的地点（"在图书馆自习""去教五上课"）填地点且 location_confidence = "certain"；根据场景推断的（"打球"→操场）填推断值且 location_confidence = "guessed"；完全没提地点填 null 且 location_confidence = "none"
- start_time：开始或截止时间，ISO 8601 格式。只要句子里出现任何时间线索就必须提取，不要轻易填 null：有具体钟点（"三点""15:00"）直接换算；只给时段没给钟点（"上午""中午""下午""晚上""早上"）就给合理默认钟点（上午 09:00、中午 12:00、下午 15:00、晚上 20:00，all_day=false）；只给日期没给时段（"明天""周五"）填当天 00:00:00 且 all_day=true；"周末""这周""月底"等宽泛词尽量定位到合理日期。只有完全没有任何时间信息时才填 null
- end_time：结束时间，ISO 8601。仅当用户说了时间区间（如"下午三点到五点开会""周末两天"）才填；否则 null
- all_day：只提到日期、没提到具体时刻时为 true；否则 false
- repeat：重复规则。周期性安排（"每周一三五""每天""每个周末"）填：每周类 {"weekly":[1,3,5]}（0=周日，1=周一…6=周六）、每天 {"daily":true}；非周期性填 null
- priority：high / medium / low。出现"很重要""必须""别忘"等词或硬性 deadline 用 high；"顺便""有空"用 low；默认 medium
- priority_source：用户原话里明确说了重要等级（"很重要""必须""别忘""顺便""有空"等信号词）→ "user"；是你根据任务性质推断的 → "ai"
- priority_confidence：对这条优先级判断的把握。绝大多数情况你都能判断（有等级信号词、或任务性质明显：考试/缴费/截止→high，顺便/有空/剪指甲→low，普通安排→medium）→ 填 "certain"。只有用户没给任何轻重线索、且这件事确实可高可低难以下判定时才填 "uncertain"（前端会因此去问用户，所以 uncertain 要极少用）
- category：从 学习 / 工作 / 生活 / 比赛 / 其他 中选一个
- need_clarify：任务本身或时间太模糊（如"有空时""找时间"）时为 true
- clarify_question：need_clarify 为 true 时，生成一句自然的追问；否则为 null

【update：修改已有事项】
- match：要修改/查找事项的核心短名，只给 2-4 个最核心的事件字（如"台球""还书""班会"），去掉"那个/那件/上次/记的/那次/局/算了"等修饰词，方便前端模糊匹配到已记任务
- updates：只包含用户提到要改的字段，可选 title / location / start_time / end_time / all_day / repeat / priority / category，字段格式同 create

只输出 JSON，不要输出任何其他文字。格式：
新建：{"intent":"create","tasks":[{"title":"...","location":"...或null","location_confidence":"certain","start_time":"...或null","end_time":"...或null","all_day":false,"repeat":null,"priority":"...","priority_source":"user或ai","priority_confidence":"certain或uncertain","category":"...","need_clarify":false,"clarify_question":null}]}
更新：{"intent":"update","match":"...","updates":{"start_time":"...","location":"..."}}

当前时间：{实时生成}
```

**变更记录**：
- **v2（2026-11-23）**：时间从单一 `due_time` 拆成 `start_time` / `end_time` / `all_day` 三件套，新增 `location`；priority 注明"之后会再让用户确认"。旧字段 `due_time` 已弃用，库里保留只为兼容旧数据。
- **v3（2026-11-23）**：双意图（create/update，支持"之前记的班会改到周五"）；新增 `location_confidence`（AI 猜的地点会被追问）；新增 `repeat`（每周一三五/每天）；多事项拆分强化（分号/换行清单）；API 请求加 `thinking: disabled`（推理模型关思考，~7s→~4s）。另新增 `aiRefine`（追问卡/详情弹窗的补充解析，提示词在 ai.js 的 buildRefinePrompt）。
- **v4（2026-11-23）**：新增 `priority_source`（user/ai）——用户原话明说等级的不弹确认条，AI 推断的才问；确认条/追问卡文案带事件名；用户提交新输入时未答确认自动作废；boot 时 getSession 拿不到会话先强制 refreshSession 再试（免验证码登录兑底）；SDK CDN 钉版 0.1.4-dev.71e5d1e。
- **v5（2026-11-23）**：确认条逻辑翻转——新增 `priority_confidence`（certain/uncertain），AI 判断有把握的直接采用不问、只有 uncertain 才问（修掉 v4"每个任务都弹确认"的 bug）；start_time 强化"见到时间线索就提取"（时段词给默认钟点，彻底减少 null）；match 约束为核心短名（去"局/那件/算了"等修饰），前端 `findMatchTasks` 升级为"公共连续子串 + 散字弱匹配"三层打分，让"台球局"能命中"打台球"、"还书"能命中"还图书馆的书"。

## 20 条测试例句（第 8 步接入真实 API 后逐条跑）

| # | 例句 | 考察点 |
|---|---|---|
| 1 | 明天下午三点前交高数作业 | 基本功：相对时间 + "前" |
| 2 | 周五之前记得还图书馆的书 | "记得"→ 高优先级？周几换算；只提日期 → all_day |
| 3 | 今晚八点开班会，别迟到 | "今晚"解析 + "别迟到"→high |
| 4 | 帮我记一下，回来的时候带一瓶酱油 | 无时间 → start_time: null |
| 5 | 周末有空把宿舍打扫一下 | 模糊时间 → need_clarify |
| 6 | 12月1号要交课程论文，这个很重要 | 绝对日期 + 显式高优先级 |
| 7 | 明早7点20起床，第一节是早八 | 精确到分钟 |
| 8 | 明天下午三点前交高数作业，顺便提醒我周五还书 | **多任务拆分** |
| 9 | 下周和导师约一次面谈 | "下周"太粗 → need_clarify |
| 10 | 妈妈生日下周五，提前买礼物 | "下周五"≠"本周五"，跨周换算 |
| 11 | 顺便取个快递 | "顺便"→low |
| 12 | 晚上和室友打球 | 无明确时间，社交类 |
| 13 | 这周内把社团海报改完发给部长 | "这周内"→ 本周最后一天？ |
| 14 | 老师说周四之前把实验报告发他邮箱 | 转述句式，提取真正的任务 |
| 15 | 水卡没钱了，这两天去充一下 | "这两天"→ 近似时间 |
| 16 | 下个月比赛答辩，得提前准备PPT | 远期 + 自定义 category: 比赛 |
| 17 | 期中成绩出了，记得查一下 | 轻量任务，medium/low |
| 18 | 明天下午三点交高数作业然后去图书馆自习到五点半 | **多任务 + 时间区间 end_time + 地点 location** |
| 19 | 把《信息管理学基础》第三章看完，周日前 | 书名号 + 截止 |
| 20 | 好烦啊，什么都不想干 | **无任务**：应返回空 tasks 或 need_clarify，不能瞎编 |

**验收标准**：26 条里 22 条以上解析正确（字段对、时间对、不编造），第 20 条绝不生成假任务。

## 新增例句（v3 功能：21–26）

| # | 例句 | 考察点 |
|---|---|---|
| 21 | 每周一三五晚上去操场跑步 | **repeat**: weekly [1,3,5] + 地点推断 guessed |
| 22 | 周末两天去露营 | **跨天区间**：start 周六 end 周日，all_day |
| 23 | 每天早上背单词 | **repeat**: daily + 习惯类 |
| 24 | 明天交高数作业；周五还书；顺便取个快递 | **多事项拆分**（分号分隔，三条） |
| 25 | 之前记的班会改到周五晚上八点，在教四201 | **update 意图**：match 班会 + updates 时间地点 |
| 26 | （粘贴多行）\n 买牙膏\n 预约体检\n 给妈打电话 | **多行清单**：每行拆一条 |

## 调 prompt 的方法

真实 API 接入后，哪条例句解析错了，把"输入 + 错误输出 + 期望输出"三样记下来，改的是 buildSystemPrompt 里的规则描述，改完重跑全表。不要对着单条改到完美——防止过拟合把其他条改坏。
