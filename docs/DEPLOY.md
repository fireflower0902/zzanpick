# 배포와 데이터베이스 검토

2026-12-25에 공식 문서와 요금표를 보고 정리했습니다. 아직 적용한 것은 없습니다. 요금은 바뀔 수 있으니 신청하기 전에 링크를 다시 확인하세요.

## 수입이 생기기 전: 무료로 시작하기

2026-12-27에 공식 문서로 다시 확인했습니다.

**데이터베이스에는 돈이 들지 않습니다.** 짠픽의 DB는 SQLite 파일 하나이고 지금 20MB쯤입니다. 돈이 드는 것은 DB가 아니라 하루 종일 켜 두는 서버입니다. 그래서 DB 서비스를 따로 빌리지 않고, 무료로 켜 둘 곳만 고르면 됩니다.

| 단계 | 어디에서 | 한 달 | 할 일 |
|---|---|---|---|
| 1. 지금 | 내 컴퓨터에서 수집과 운영, 고객 화면은 GitHub Pages 시험판 | $0 | 없음 |
| 2. 공개 | Oracle Cloud 무료 서버 한 대 + SQLite + R2 백업 | $0 + 도메인 값 | 가입, 도메인 구입 |
| 3. 수입이 생기면 | 아래 "추천"의 유료 서버 | $7 + 도메인 값 | DB 파일 하나만 옮김 |

세 단계 모두 같은 코드와 같은 DB 파일을 씁니다. 옮길 때 고칠 것이 없습니다.

**무료 서버 비교**

| | Oracle Cloud (추천) | Google Cloud | 내 컴퓨터 + Cloudflare 터널 |
|---|---|---|---|
| 무료 범위 | [2 OCPU, 메모리 12GB, 디스크 200GB](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | [e2-micro 1대, 디스크 30GB, **나가는 전송 월 1GB**](https://docs.cloud.google.com/free/docs/free-cloud-features) | 컴퓨터가 켜져 있는 동안 |
| 위치 | 가입할 때 고른 지역. 한국을 고릅니다 | 미국 세 곳뿐이라 느림 | 집 |
| 걸리는 점 | 이레 동안 CPU·네트워크·메모리를 모두 20% 미만으로 쓰면 회수할 수 있음 | 전송 1GB는 지도와 그림을 보내기에 모자람 | 덮개를 닫거나 재시동하면 앱이 멈춤 |

- Oracle은 2026년 6월에 무료 한도를 [예고 없이 절반으로 줄인 적이 있습니다](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/). 언제든 다시 바뀔 수 있으니 백업을 반드시 Oracle 밖(R2)에 둡니다.
- 서버를 12GB로 크게 만들지 말고 1 OCPU, 2GB로 만듭니다. 짠픽에는 이걸로 넉넉하고, 메모리 사용률이 20%를 넘겨 노는 서버로 보일 일도 줄어듭니다.
- 무료 서버는 한국 지역에 자리가 없어 만들어지지 않을 때가 있습니다. 이때는 3단계로 바로 가는 편이 낫습니다.
- 주소만 있으면 되는 [임시 터널](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)은 시험용입니다. 켤 때마다 주소가 바뀌고 멈추지 않는다는 보장이 없어 고객에게 열면 안 됩니다.
- Supabase 같은 DB 서비스는 지금 옮기지 않습니다. 무료는 500MB까지이고 한 주 동안 쓰지 않으면 멈추며, 짠픽의 모든 조회 코드를 고쳐야 합니다.

**무료로 버틸 수 있는 크기**: R2 백업은 10GB까지 무료이고 DB는 20MB입니다. DB보다 먼저 모자라는 것은 서버 메모리입니다.

## 추천 (수입이 생긴 뒤)

| 무엇 | 추천 | 한 달 비용 |
|---|---|---|
| 서버 | AWS Lightsail 1GB 한 대, 서울 리전 | $7 |
| 데이터베이스 | 지금 쓰는 SQLite 그대로 | $0 |
| 자동 백업 | Litestream → Cloudflare R2 | $0 (10GB까지) |
| HTTPS | Caddy | $0 |
| 운영자 화면 | 별도 주소 + Cloudflare Access + 운영자 로그인 | $0 (50명까지) |

도메인 값은 따로 듭니다. 회원이 늘어 메모리가 모자라면 2GB($12)로 올립니다.

이 구성을 고른 이유는 세 가지입니다.

1. 지금 코드가 바꿀 것 없이 거의 그대로 돌아갑니다. 외부 패키지가 없고 DB도 파일 하나입니다.
2. 15분마다 도는 수집, 예약 게시, 알림 계산에는 늘 켜져 있는 서버가 필요합니다.
3. 문제가 생겼을 때 볼 곳이 서버 한 대뿐입니다.

## 데이터베이스

### 지금 규모
DB 파일은 약 20MB이고, 대부분이 이벤트 지도와 식당 12,494곳입니다. 회원 기록은 한 사람이 하루 몇 줄이라 천천히 늘어납니다.

SQLite 공식 문서는 [하루 접속 10만 번 아래의 웹사이트라면 무리가 없다](https://sqlite.org/whentouse.html)고 적고, 이 숫자도 넉넉하게 낮춰 잡은 값이라고 설명합니다.

### 비교

| | SQLite (추천) | Supabase Postgres | 서버에 직접 Postgres |
|---|---|---|---|
| 비용 | $0 | 무료 500MB, 이후 [월 $25부터](https://supabase.com/pricing) | 서버를 2GB 이상으로 |
| 코드 변경 | 없음 | 모든 쿼리를 비동기로 바꾸고 문법도 고쳐야 함 | 왼쪽과 같음 |
| 백업 | Litestream으로 계속 복사 | Pro는 매일, 7일 보관. 무료는 없음 | 직접 구성 |
| 서버 여러 대 | 안 됨 | 됨 | 됨 |
| 주의할 점 | 쓰기는 한 번에 하나씩 | 무료는 1주일 안 쓰면 멈춤 | 관리할 것이 가장 많음 |

Supabase에는 [서울 리전](https://supabase.com/docs/guides/platform/regions)이 있어서 나중에 옮기기 좋습니다.

### Postgres로 옮길 때
아래 가운데 하나라도 해당하면 옮깁니다. 그전에는 옮겨서 얻는 것이 적습니다.

- 서버를 두 대 이상 켜야 할 때
- 쓰기가 몰려 "database is locked" 오류가 기록에 나올 때
- 여러 사람이 DB에 직접 붙어 분석해야 할 때

옮길 때 손볼 곳: `prepare().get()`을 쓰는 모든 쿼리(지금은 결과를 바로 받는 동기 방식), `datetime('now')` 같은 날짜 함수, `INSERT OR IGNORE`, 한글 검색에 쓰는 `LIKE`.

### `node:sqlite` 안정성
Node 24.15부터 [출시 후보(Release candidate)](https://nodejs.org/docs/latest-v24.x/api/sqlite.html) 단계입니다. 서버에는 Node 24.15 이상을 깔고, Node의 큰 버전을 올릴 때는 시험을 먼저 돌립니다.

## 서버

| | Lightsail (추천) | Fly.io | Vercel |
|---|---|---|---|
| 1GB 비용 | [$7](https://aws.amazon.com/lightsail/pricing/) (디스크 40GB, 전송 2TB 포함) | [$6.70](https://docs.fly.io/about/pricing) + 디스크 $0.15/GB | 요금보다 구조가 문제 |
| 가까운 곳 | 서울 | 도쿄 (서울 없음) | 서울 |
| SQLite | 됨 | 됨 (볼륨 필요) | **안 됨** |
| 15분마다 수집 | 됨 | 됨 | 별도 예약 기능으로 다시 짜야 함 |

Vercel은 [실행 중에 파일을 저장할 수 없어서](https://vercel.com/docs/functions/runtimes) 지금 구조와 맞지 않습니다. 쓰려면 DB부터 Postgres로 바꿔야 합니다.

Lightsail 요금표에서 서울만 따로 적은 값은 찾지 못했습니다. 만들 때 화면에 나오는 금액을 확인하세요.

## 전체 모습

```
휴대폰 ──HTTPS──▶ Caddy ──▶ 고객 서버 127.0.0.1:5173 ─┐
                                                      ├─▶ SQLite 파일 ──Litestream──▶ R2
운영자 ──Cloudflare Access──▶ 터널 ──▶ 운영자 서버 127.0.0.1:5174 ─┘
```

고객 서버와 운영자 서버는 이미 나뉘어 있습니다. 고객 주소에서는 `/api/admin/`이 열리지 않고, 운영자 서버는 기본이 `127.0.0.1`이라 밖에서 바로 들어올 수 없습니다.

## 출시 전에 코드에서 고칠 것

| 항목 | 이유 |
|---|---|
| 고객 서버도 `127.0.0.1`에서만 받게 하기 | Caddy를 거치지 않고 들어오는 길을 막음 |
| 가입·글쓰기 횟수 제한 | 지금은 닉네임만 있으면 끝없이 가입할 수 있음 |
| 소셜 로그인 | 지금은 되찾기 코드를 잃으면 기록을 찾을 수 없음 |
| `DEMO_SEED=0`, 시험용 회원 지우기 | 가짜 글과 평가가 섞이지 않게 |
| 내 위치 거리 계산을 휴대폰 안에서 하기 | 지금은 짠내존이 위치 좌표를 서버로 보냄. 아래 "법" 참고 |
| 이용약관, 개인정보 처리방침 화면 | 아래 "법" 참고 |
| `robots.txt` | 검색 |
| `PUBLIC_URL`을 실제 주소로 | 카카오톡 공유 그림은 전체 주소가 있어야 보임. 그림은 `scripts/brand.mjs`로 만들어 둠 |

## 설치 순서

서버 주소, 도메인, 키는 본인 것으로 바꿉니다.

1. **서버 만들기**: Lightsail에서 서울, Ubuntu LTS, 1GB를 고릅니다. 고정 IP를 붙이고 방화벽은 22, 80, 443만 엽니다.
2. **도메인 연결**: `app.내도메인`을 고정 IP로 연결합니다.
3. **설치**: Node 24.15 이상과 [Caddy](https://caddyserver.com/docs/install)를 깝니다.
4. **코드 받기**
   ```bash
   sudo useradd -r -m -d /srv/jjanpick jjanpick
   sudo -u jjanpick git clone https://github.com/fireflower0902/zzanpick.git /srv/jjanpick/app
   sudo -u jjanpick mkdir -p /srv/jjanpick/data
   ```
5. **지금 DB 옮기기**: 운영자 화면 → 설정 → "지금 백업"으로 만든 파일을 `/srv/jjanpick/data/jjanpick.db`로 보냅니다. 켜져 있는 DB 파일을 그대로 복사하면 최근 기록이 빠질 수 있습니다.
6. **환경변수** `/srv/jjanpick/env` (권한 600)
   ```
   PORT=5173
   ADMIN_PORT=5174
   DB_PATH=/srv/jjanpick/data/jjanpick.db
   PUBLIC_URL=https://app.내도메인
   DEMO_SEED=0
   CRAWL_INTERVAL_MIN=15
   ```
7. **서비스 등록** `/etc/systemd/system/jjanpick.service`
   ```ini
   [Unit]
   After=network-online.target
   [Service]
   User=jjanpick
   WorkingDirectory=/srv/jjanpick/app
   EnvironmentFile=/srv/jjanpick/env
   ExecStart=/usr/bin/node server/server.js
   Restart=always
   NoNewPrivileges=true
   ProtectSystem=strict
   ReadWritePaths=/srv/jjanpick/data
   [Install]
   WantedBy=multi-user.target
   ```
   `sudo systemctl enable --now jjanpick`
8. **HTTPS** `/etc/caddy/Caddyfile`. [인증서는 Caddy가 알아서 받고 갱신합니다](https://caddyserver.com/docs/automatic-https).
   ```
   app.내도메인 {
     reverse_proxy 127.0.0.1:5173
   }
   ```
9. **운영자 계정 만들기**: 첫 계정은 서버가 켜진 컴퓨터에서만 만들 수 있습니다. 내 컴퓨터에서 `ssh -L 5174:127.0.0.1:5174 서버`로 붙은 뒤 `http://localhost:5174`를 열고 비밀번호를 정합니다.
10. **운영자 주소 열기**: 혼자 쓴다면 9번의 `ssh` 방법만으로도 충분합니다. 휴대폰이나 다른 사람도 써야 하면 Cloudflare 터널로 `ops.내도메인`을 `127.0.0.1:5174`에 연결하고, [Cloudflare Access](https://www.cloudflare.com/plans/zero-trust-services/)에서 허락한 이메일만 통과시킵니다. 그 뒤에도 운영자 로그인을 한 번 더 거칩니다.

### 새 버전 올리기
```bash
cd /srv/jjanpick/app && sudo -u jjanpick git pull && sudo systemctl restart jjanpick
```
DB 칸은 서버가 켜질 때 저절로 늘어납니다. 있는 칸을 지우거나 바꾸지는 않습니다. 올리기 전에 운영자 화면에서 백업을 한 번 누르세요. 다시 켜는 몇 초 동안은 접속이 끊깁니다.

## 백업과 복구

1. **계속 복사**: [Litestream](https://litestream.io/guides/s3-compatible/)이 바뀐 내용을 R2로 보냅니다. [R2는 10GB까지 무료이고 내려받는 비용이 없습니다](https://developers.cloudflare.com/r2/pricing/).
   ```yaml
   # /etc/litestream.yml
   dbs:
     - path: /srv/jjanpick/data/jjanpick.db
       replica:
         type: s3
         bucket: jjanpick-backup
         path: db
         endpoint: https://계정ID.r2.cloudflarestorage.com
         region: auto
         access-key-id: ${R2_KEY}
         secret-access-key: ${R2_SECRET}
   ```
   두 서버가 같은 경로로 복사하면 백업이 망가집니다. 시험 서버는 `path`를 다르게 둡니다.
2. **서버 통째로**: Lightsail 스냅샷. GB당 월 $0.05입니다.
3. **손으로**: 운영자 화면 → 설정 → "지금 백업". 큰 작업 전에 씁니다. 같은 서버 안에 저장되므로 이것만 믿으면 안 됩니다.

**복구 연습은 출시 전에 꼭 한 번 합니다.** 해 보지 않은 백업은 없는 것과 같습니다.
```bash
litestream restore -o /tmp/restore.db /srv/jjanpick/data/jjanpick.db
sqlite3 /tmp/restore.db "PRAGMA integrity_check; SELECT COUNT(*) FROM users;"
```

## 지켜볼 것
- 접속 확인: 5분마다 `https://app.내도메인/api/home`을 불러 200이 오는지 봅니다.
- 수집: 운영자 화면 → 찾아오기 → 수집 상태
- 기록: `journalctl -u jjanpick -f`
- 디스크: 70%를 넘으면 `data/backups`의 오래된 파일부터 옮깁니다.

지도는 [OpenFreeMap](https://openfreemap.org/)을 씁니다. 무료이고 상업적으로 써도 되지만 멈추지 않는다는 보장은 없습니다. 지도 아래의 출처 표시는 지우면 안 됩니다. 멈추면 목록만으로도 쓸 수 있습니다.

## 법

법률 자문이 아닙니다. 출시 전에 담당 기관이나 전문가에게 확인하세요.

**위치정보** ([위치정보법](https://www.nepla.ai/law/%EC%9C%84%EC%B9%98%EC%A0%95%EB%B3%B4%EC%9D%98%20%EB%B3%B4%ED%98%B8%20%EB%B0%8F%20%EC%9D%B4%EC%9A%A9%20%EB%93%B1%EC%97%90%20%EA%B4%80%ED%95%9C%20%EB%B2%95%EB%A5%A0), 2025-10-01 시행본 기준)
- 위치를 이용하는 서비스는 신고 대상입니다(제9조). 소상공인과 1인 창조기업은 신고 없이 시작할 수 있지만, 한 달 넘게 계속하면 시작한 날부터 한 달 안에 신고해야 합니다(제9조의2).
- 짠내존은 "내 주변"을 누를 때 좌표를 서버로 보내 거리를 셉니다. 저장하지는 않습니다. 이 경우도 신고 대상인지는 확인하지 못했습니다.
- 그래서 **거리 계산을 휴대폰 안에서 하도록 바꾸는 것**을 권합니다. 좌표가 휴대폰 밖으로 나가지 않으면 판단이 훨씬 단순해집니다. 다만 이때도 신고가 필요 없는지는 기관에 물어봐야 합니다.

**개인정보** (개인정보 보호법)
- 처리방침을 공개해야 합니다(제30조). 우리 앱이 갖고 있는 것은 닉네임, 가계부, 응모 기록, 글입니다. 소셜 로그인을 붙이면 받아 오는 항목이 더해집니다.
- 만 14세 미만은 보호자 동의가 필요합니다(제22조의2). 가장 간단한 방법은 가입할 때 만 14세 이상인지 확인하는 것입니다.

## 비용이 늘어나는 순서

| 상황 | 구성 | 한 달 |
|---|---|---|
| 지금 (시험) | GitHub Pages 시험판 | $0 |
| 출시 | Lightsail 1GB + R2 | $7 + 도메인 |
| 메모리가 모자람 | Lightsail 2GB | $12 + 도메인 |
| 서버 두 대가 필요함 | Lightsail 2대 + Supabase Pro | $49부터 (2GB 두 대 $24 + $25) |

## 출시하는 날 확인할 것
- [ ] 위 "코드에서 고칠 것"을 모두 끝냄
- [ ] 시험용 회원과 글이 없음 (운영자 화면 → 설정에 경고가 없어야 함)
- [ ] 백업에서 되살려 봄
- [ ] `https://app.내도메인/api/admin/overview`가 404
- [ ] 바깥에서 `http://서버IP:5173`과 `:5174`가 열리지 않음
- [ ] 아이폰 사파리와 안드로이드 크롬에서 가입, 응모, 가계부, 지도를 써 봄
- [ ] 게시 중인 이벤트의 링크 점검
- [ ] 네이버·카카오 키를 넣었다면 운영자 화면에서 한 번 검색해 봄
