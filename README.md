# ASHEN REALM · 재의 영역

브라우저에서 바로 즐기는 2D 방치형 웹 MMORPG — **프론트엔드(GitHub Pages, 0원) + API(Render 무료, 0원) + PostgreSQL(Neon 무료, 0원)** 구조.

- 게임(웹): https://ksj118.github.io/ashen-realm/
- API 상태: `GET /api/health` → `{"ok":true,"driver":"postgres",...}`

## 구조

| 경로 | 설명 |
|---|---|
| `apps/web/` | PixiJS 클라이언트(Vite + TypeScript). 정적 빌드는 `docs/` 에 커밋되어 GitHub Pages 가 서빙 |
| `apps/server/` | Fastify API 서버(전투·경제·거래소·채팅·길드·게시판·살아있는 월드). `dist/server.cjs` 단일 번들 |
| `packages/core/` | 클라·서버 공용 전투/콘텐츠 엔진 |
| `deploy/Dockerfile` | 서버 멀티스테이지 Node 22 이미지 |
| `deploy/migrations/` | PostgreSQL 스키마(001_init.sql = 001~005 통합) — 서버 기동 시 자동 마이그레이션도 수행 |
| `render.yaml` | Render 무료 Web Service Blueprint |
| `docs/` | GitHub Pages 배포본(빌드 산출물). `docs/config.js` 의 `window.__ASHEN_API_BASE__` 가 백엔드 주소 |

## 로컬 실행

```bash
# 서버(SQLite 기본, 8787)
cd apps/server && npm ci && npm run build && npm start

# 웹 개발 서버(5173, /api → 8787 프록시)
cd apps/web && npm ci && npm run dev
```

## 배포

### 웹 (GitHub Pages)

```bash
cd apps/web && VITE_BASE=/ashen-realm/ npm run build
# dist/ → docs/ 복사 후 docs/config.js 의 apiBase 를 백엔드 URL 로 설정하고 main 에 push
```

GitHub 저장소 Settings → Pages → Source: `Deploy from a branch` → `main` / `docs`.

### API (Render)

1. Render → New → Blueprint → 저장소 `ksj118/ashen-realm` 선택 (`render.yaml` 자동 인식, Free 플랜)
2. 환경변수 `DATABASE_URL` 에 Neon PostgreSQL 연결 문자열 입력
3. 배포 후 `https://<서비스>.onrender.com/api/health` 확인
4. `docs/config.js` 의 `window.__ASHEN_API_BASE__ = 'https://<서비스>.onrender.com';` 로 맞춰 push

### 환경변수

| 이름 | 값 | 설명 |
|---|---|---|
| `DB_DRIVER` | `postgres` | 운영 DB |
| `DATABASE_URL` | `postgresql://...` | Neon 연결 문자열 |
| `PG_SSL` | `no-verify` | TLS 사용(인증서 체인 검증 생략) |
| `CORS_ORIGINS` | `https://ksj118.github.io` | 허용 오리진(쉼표 구분, `*` 전체). localhost/127.0.0.1 은 자동 허용 |
| `HOST` / `PORT` | `0.0.0.0` / 호스팅이 주입 | 리슨 주소 |

## 무료 티어 참고

- Render 무료 Web Service 는 15분 비활성 시 슬립하며 첫 요청에 30~60초 정도 걸릴 수 있다(이후 깨어나면 정상 속도).
- Neon 무료 플랜은 카드 없이 사용 가능하며 비활성 시 컴퓨트를 0으로 줄였다가 요청 시 자동 기동한다.
- 두 서비스 모두 신용카드 등록·유료 전환 없이 동작하도록 설정되어 있다.
