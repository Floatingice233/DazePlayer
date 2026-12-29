# QQ音乐 / 酷狗音乐 公开 Web 接口配方

> 实测环境：2026-12-29，Windows，Node 24（仅内置 `fetch` / `node:crypto`，零第三方依赖，零登录）。
> 结论先行：**两个站点的「取流」都完全可用且无需登录**；酷狗「搜索」可用（有分页，20 条/页），
> **QQ 的正式搜索接口在本机 IP 上被反爬**（实测 0/6 成功、偶发放行），需退化到联想接口（通常 4 条）。
> **关键：vkey/签名成功 ≠ 能播**，QQ 存在「vkey 正常但 CDN 404 file not exist」，必须真实探测（§2.4）。
> 所有结论均由 `probe/qq.mjs`、`probe/kugou.mjs` 打印的真实字节/状态码佐证。

## 0. 通用约定

| 项 | 值 |
| --- | --- |
| User-Agent | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36` |
| 是否必须登录 | **否**（两端搜索/取流均匿名可用） |
| Cookie / mid | QQ：不需要。酷狗：`trackercdn` 路径不需要 cookie；`wwwapi` 旧路径需要 `kg_mid`（现已不推荐，见 §2.4） |
| 音频格式 | QQ 取到 mp3（M500 128k）或 m4a（C400）；酷狗固定 128k mp3 |
| 直链有效期 | 约 **数小时**（路径里带 `202612291326` 这类时间戳），不要落库长期复用 |

---

## 1. 酷狗音乐（全部实测通过 ✅）

### 1.1 关键词搜索

```
GET https://songsearch.kugou.com/song_search_v2
    ?keyword=<urlencoded>&page=1&pagesize=20
    &platform=WebFilter&format=json&userid=0&clientver=2000
```

- 必需 headers：`User-Agent`、`Referer: https://www.kugou.com/`
- 参数：`keyword` 关键词；`page` 从 1 开始；`pagesize` 实测 20 可用；`total` 给出总命中数（如 480）
- 无签名、无 cookie
- 响应：`{"status":1,"data":{"total":480,"lists":[...]}}`，`status!==1` 即失败

字段映射：

| 需求 | 字段 |
| --- | --- |
| 歌名 | `SongName` |
| 歌手 | `SingerName`（多名用「、」连接） |
| 时长(秒) | `Duration` |
| 歌曲 hash（取流 id） | `FileHash`（128k mp3 源）；高音质另有 `HQFileHash` / `SQFileHash` |
| 专辑 id | `AlbumID` |
| 专辑名 | `AlbumName` |
| 封面 | `Image` → 形如 `http://imge.kugou.com/stdmusic/{size}/2023.../x.jpg`，把 `{size}` 换成 `480`/`240`/`150` |
| 付费提示 | `PayType`、`Privilege`（见 §1.3） |

备用搜索（字段更少，无封面）：`GET http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=<kw>&page=1&pagesize=10`
→ `data.info[]`，映射 `songname` / `singername` / `duration` / `hash` / `album_id` / `album_name`。
⚠️ 本机 `mobilecdn.kugou.com` 的 **HTTPS 证书不匹配**（返回 `*.cdn.myqcloud.com` 的通配证书，
`ERR_TLS_CERT_ALTNAME_INVALID`），只能走 `http://`。`songsearch.kugou.com` 的 https 正常，**优先用它**。

### 1.2 取流（签名算法在此）

```
GET https://trackercdn.kugou.com/i/v2/
    ?key=<md5>&hash=<hash 小写>&appid=1005&pid=2&cmd=25&behavior=play&album_id=<AlbumID>
```

**唯一签名逻辑**（无时间戳、无 cookie）：

```js
const md5 = (s) => require('node:crypto').createHash('md5').update(s, 'utf8').digest('hex');
const key = md5(hash.toLowerCase() + 'kgcloudv2');   // 注意 hash 必须先转小写
```

- 必需 headers：`User-Agent`、`Referer: https://www.kugou.com/`（实测不带 Referer 也能通）
- `album_id` 可省略；`appid=1005&pid=2&cmd=25&behavior=play` 是固定值

成功响应（`status:1`）：

```json
{"status":1,"extName":"mp3","fileSize":3563332,"bitRate":128023,
 "url":["http://fsandroid.tx.kugou.com/202612291326/<32hex>/v3/<hash>/yp/full/ap1005_pi2_ct440100_s4279678812.mp3"]}
```

- `url[0]` 即音频直链；`http:` 换成 `https:` 同样可用
- **实测字节验证**：`200 / content-type: audio/mpeg / content-length: 3563332 / accept-ranges: bytes`，
  下载得到 3563332 字节，首 4 字节 `49443303`（`ID3`+v2.3），是真 MP3
- **Range 支持**：`Range: bytes=0-1023` → `206`，`Content-Range: bytes 0-1023/3563332`（可拖动进度条）

失败响应（**无 `url` 字段**）：

```json
{"status":2,"trans_param":{"classmap":{"attr0":234885128},"display":32,"display_rate":1}}
```

`status:0` + `{"error":"Bad key"}` = 你的 `key` 算错了（最常见原因：忘了 `toLowerCase()`）。

### 1.3 怎么判断「能播 / 不能播」

- **权威判据只有取流响应本身**：有 `status:1` 且有 `url[0]` → 能播；`status:2` → 拿不到（VIP/付费/无版权）。
- 搜索结果的 `PayType` / `Privilege` 只能当**粗略预判**（省一次请求）：
  - `PayType=0 & Privilege=0` → 几乎必能播
  - `PayType=3 & Privilege=10` → 实测 **全部失败**（周杰伦《晴天》《稻香》《夜曲》《七里香》等）
  - `PayType=3 & Privilege=8` → **仍能播**（实测 稻香女声版、晴天 DJ 版均返回 `status:1`）
  - 结论：**只有 `Privilege=10` 可以安全预判为不可播**，其余一律以取流结果为准。
- 实测样本（`node probe/kugou.mjs 晴天`）：周杰伦原版 `status=2` 失败；蓝心羽版、温柔女声版、
  周杰伦小公举版全部 `status=1` 成功。

### 1.4 已试过但不可用的路径（省你时间）

| 接口 | 结果 |
| --- | --- |
| `complexsearch.kugou.com/v2/search/song` | `{"status":0,"error_code":20006,"error_msg":"err signature"}` → 需要复杂签名，放弃 |
| `wwwapi.kugou.com/yy/index.php?r=play/getdata`（带 `kg_mid` cookie + `signature`） | `{"status":0,"err_code":30020}`，签名算法需 `NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt` 前缀包裹排序参数但**新版已追加其它校验**，走不通 → 不必用 |
| `mobilecdn.kugou.com` 的 HTTPS | 证书域名不匹配（见 §1.1） |
| `trackercdn ... key=md5(hash+'kgcloud')` | `{"status":0,"error":"Bad key"}` |

---

## 2. QQ音乐（取流 ✅ / 搜索 ⚠️ 受限）

### 2.1 搜索（正式接口：本机被封）

```
POST https://u.y.qq.com/cgi-bin/musicu.fcg
Content-Type: application/json;charset=UTF-8
Referer: https://y.qq.com/

{"req_1":{"module":"music.search.SearchCgiService","method":"DoSearchForQQMusicDesktop",
          "param":{"query":"晴天","num_per_page":10,"page_num":1,"search_type":0}}}
```

- **不需要签名**（这一点已被两次成功响应证实，见下）
- 成功响应：`req_1.code === 0`，数据在 `req_1.data.body.song.list[]`
- 字段映射：`name` 歌名 / `singer[].name` 歌手 / `interval` 时长(秒) / `mid` **songmid（取流 id）** /
  `album.id` 专辑 id / `album.mid` 专辑 mid（拼封面）/ `pay.pay_play` 付费标记

**⚠️ 实测现状：本机 IP 调用该接口基本都被拒，返回 `req_1.code = 2001` 且列表为空。**
证据（同一请求，多轮、多方式）：

```
GET  ?format=json&data=…   → code=2001  songs=0
POST body JSON             → code=2001  songs=0
+ comm 变体 (ct24/cv4747474/ct11) → code=2001 / 空
+ Cookie pgv_pvid / uin / qm_keyst → code=2001 songs=0
间隔 3s 连打 6 次 → 0/6 成功（estimate_sum 变成 140108046885880 这类垃圾值 = 被判为异常流量）
```

但侦察期间**确有 3 次成功返回完整数据**（`code=0`：一次 10 条且带分页元信息 `sum/estimate_sum≈1100`，
两次 5 条），说明接口本身**不需要登录也不需要签名**，纯粹是 IP/频次反爬且**间歇性**放行。
→ 主程序应实现：**正式搜索重试 2 次 → 仍 2001 则自动退回 §2.2 联想接口**，不要死磕重试。

### 2.2 搜索兜底：联想接口（稳定 ✅ 但通常只有 4 条）

```
GET https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg
    ?key=<kw>&format=json&inCharset=utf8&outCharset=utf-8
```

- 必需 headers：`User-Agent`、`Referer: https://y.qq.com/`
- 实测稳定性 **多次全中，从未失败**，无签名无 cookie
- 返回 `data.song.itemlist[]`，每项只有 `name` / `singer`（**字符串**，非数组）/ `mid` / `id`
- **局限（重要）**：通常只有 **4 条**（`data.song.count` 也是 4），**无分页**（加 `&num=20` 无效），
  且**不含时长、专辑、封面** → 必须配合 §2.3 补全。
- 顺带可用：`data.album.itemlist[]`（含 `pic` 封面）、`data.singer.itemlist[]`

### 2.3 批量补全元数据（稳定 ✅）

```
GET https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=<urlencoded JSON>
Referer: https://y.qq.com/

{"req_1":{"module":"music.trackInfo.UniformRuleCtrl","method":"CgiGetTrackInfo",
          "param":{"types":[0,0,0],"mids":["<mid1>","<mid2>","<mid3>"]}}}
```

- `types` 与 `mids` 一一对应，长度必须一致
- 返回 `req_1.data.tracks[]`，**一次请求可批量拿全部字段**：

| 需求 | 字段 |
| --- | --- |
| 歌名 | `name` |
| 歌手 | `singer[].name` |
| 时长(秒) | `interval` |
| songmid（取流 id） | `mid` |
| 专辑 id / mid / 名 | `album.id` / `album.mid` / `album.name` |
| 封面 | `https://y.gtimg.cn/music/photo_new/T002R300x300M000<album.mid>.jpg` |
| 能否免费播 | `pay.pay_play`（`0` 可播，`1` 需会员） |
| 文件大小等 | `file.size_128mp3` / `size_320mp3` / `size_flac` / `media_mid` |

封面实测：`200 / content-type: image/jpeg / 33448 B`，首字节 `ffd8ff`（真 JPEG）。
尺寸把 `R300x300` 换成 `R150x150` / `R500x500` 即可。歌手头像用 `T001R300x300M000<singer.mid>.jpg`。

> 若只有单个 mid，也可用 `{"module":"music.pf_song_detail_svr","method":"get_song_detail","param":{"song_mid":"<mid>"}}`，
> 数据在 `req_1.data.track_info`（字段同上）。

### 2.4 取流（实测完全可用 ✅ 无需登录）

```
GET https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=<urlencoded JSON>
Referer: https://y.qq.com/

{"req_1":{"module":"music.vkey.GetVkey","method":"UrlGetVkey",
  "param":{"guid":"10000","songmid":["<mid>"],"songtype":[0],"uin":"0","loginflag":1,
           "platform":"20","filename":["M500<mid>.mp3","M800<mid>.mp3","C400<mid>.m4a"]}},
 "comm":{"uin":"0","format":"json","ct":24,"cv":0}}
```

- **不需要签名**，`uin:'0'`（匿名）即可
- 响应 `req_1.data`：`sip: ["http://aqqmusic.tc.qq.com/"]` + `midurlinfo[]`（与 `filename` 顺序对应）
- 拼直链：`sip[0] + midurlinfo[i].purl`（`purl` 已自带 `?guid=…&vkey=…` 查询串）
- 四个 host 实测**全部可用**（可任选，推荐 `dl.stream`）：
  - `http(s)://aqqmusic.tc.qq.com/<purl>`
  - `https://dl.stream.qqmusic.qq.com/<purl>`
  - `https://isure.stream.qqmusic.qq.com/<purl>`
- 音质：`M500`=128k mp3、`M800`=320k mp3、`C400`=m4a。**实测匿名只能拿到 `M500`**；
  `M800`/`C400` 在匿名下返回 `err_type:101404` 空 purl（需会员）。

vkey 成功的标志：`purl` 非空且 `err_type`/`result === 0`（`vkey` 长度约 123）。

**实测字节验证**（《夏日的记忆》`mid=002Tdt4x0vCVmW`）：

```
status=200  ct=audio/mpeg  clen=1833793  accept-ranges=bytes  got=1833793B  head4=49443303 (ID3)
Range: bytes=0-1023 → 206, Content-Range: bytes 0-1023/1833793
```

> ### ⚠️ 关键陷阱：vkey 成功 ≠ 能播，必须真实探测
> 有些曲目 vkey **返回 `result:0`、vkey 长度 123、purl 完整**，但拿这个 purl 去 GET 却得到：
>
> ```
> HTTP 404  content-type: audio/mpeg  body(64B):
> {"errorcode":-46628,"errormsg":"file not exist, retcode:-46628"}
> ```
>
> 实测样本：《告白气球》成毅版 `mid=000kovAN1iR1S4`、二珂版 `mid=0037GMG74LpROP` 均如此
> （sip 与 `dl.stream` 两个 host 都 404）。
> **结论：判定「能播」的唯一可靠方式是发一次真实请求**（用 `Range: bytes=0-1023` 只取 1KB，很便宜），
> 看状态码是 200/206 且首字节是 `ID3`/`ftyp`。`probe/qq.mjs` 的 `resolveSong()` 已封装此逻辑。

### 2.5 失败情形（用于区分「能播 / 无版权」）

失败分三层，按实际发生的顺序判断：

| 层 | 信号 | 含义 | 实测样本 |
| --- | --- | --- | --- |
| 1 | `err_type=104003`，purl 空 | **VIP/付费曲目**，匿名不可播 | 晴天(周杰伦)、泡沫(邓紫棋)、突然好想你(五月天)、告白气球(周杰伦) |
| 2 | `err_type=101404`，purl 空 | 该音质无资源/无权限 | 匿名请求 `M800`/`C400` 时必现 |
| 3 | vkey 正常但 GET `404` + `{"errorcode":-46628,"errormsg":"file not exist"}` | **CDN 无该文件**（曲目下架/未入库） | 告白气球(成毅)、告白气球(二珂) |
| ✅ | GET `200/206` + 首字节 `49443303`(ID3) | 能播 | 夏日的记忆、钢琴欢快节奏演奏、泡沫买卖、晴天和猫 |

`req_1.code` 恒为 `0`（不是错误信号），**真正的判据是 `err_type` 和 `purl` 是否为空**。
外层 `code` 也有异常值：`1000`（未登录态）、`104009`（`comm.ct=11` 变体）、`500020`（错误的 method）——都可忽略不用。

**搜索结果的 `pay.pay_play` 能预测第 1 层（VIP）**（实测 5/5 一致）：
`pay_play=1` → 必然 `err_type=104003`；`pay_play=0` → 不会因 VIP 失败，**但仍可能撞上第 3 层 CDN 404**。
所以 `pay_play` 只能用来做「先跳过明显不可播的」排序优化，不能当最终判决。

### 2.6 已试过但不可用的路径（省你时间）

| 接口 | 结果 |
| --- | --- |
| `c.y.qq.com/soso/fcgi-bin/client_search_cp?w=…&format=json` | `status=500`，空 body（加 Referer/Origin 也一样），**彻底不可用** |
| `y.qq.com/n/ryqq/search?w=…` HTML | `200` 但仅 11037 字节，是 JS 空壳，无 SSR 数据，不可爬 |
| `music.smartboxCgi.SmartBoxCgi / GetSmartBoxResult` | `req_1.code=500020`，不可用 |
| `musicu.fcg` 搜索加 `grp`/`remoteplace`/`comm` | 返回 `code:0` 但列表为空（`sum:0`），**参数越少越好** |

---

## 3. 给主程序的三行结论

1. **酷狗 = 主力**：搜索（分页 20/页）+ 取流（128k mp3，Range 可用）全通，零签名零登录。
   签名就一句 `key = md5(hash.toLowerCase() + 'kgcloudv2')`。
2. **QQ = 取流主力、搜索备胎**：取流匿名可用（仅 128k mp3），`err_type=104003` 即 VIP；
   搜索正式接口被反爬（2001），重试 2 次后退化到 smartbox 拿 4 条再批量补全。
3. **判断「能播」的唯一可靠方式就是真的发一次取流请求**（`Range: bytes=0-1023` 即可），别只看付费标记：
   酷狗 `Privilege=8` 的付费曲目能播；QQ `pay_play=0` 的曲目仍可能 CDN 404。
   两端脚本都封装了 `resolve*` / `verifyUrl`，返回值里直接带 `playable` 或 200/206。

## 4. 失效风险

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| 直链过期 | 路径含时间戳，约数小时失效 | 每次播放前实时换链，别缓存 URL |
| 酷狗 `key` 算法变更 | `kgcloudv2` 是硬编码盐 | 失败时检查是否 `error:"Bad key"`，届时改盐 |
| QQ 搜索反爬 | 本机 IP 实测 0/6 成功（2001） | 搜索走酷狗；QQ 只做取流，搜索仅做兜底 |
| QQ CDN 缺文件 | vkey 成功但 `-46628 file not exist` | 必须真实探测；失败即换下一个搜索结果重试 |
| QQ 匿名限 M500 | `M800`/`C400` 需会员 | 只请 `M500`，别浪费两次请求 |
| 两站均为非公开接口 | 随时可能改字段 | 对 `status`/`code`/`err_type` 做显式分支，别裸取 `data.lists[0]` |
