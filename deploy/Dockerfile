# ASHEN REALM API — 멀티스테이지 경량 Node 22 이미지 (Render / Koyeb / Fly 등 컨테이너 호스팅용)
#   빌드 컨텍스트: 저장소 루트
#   docker build -f deploy/Dockerfile -t ashen-realm-api .
#   docker run -p 8787:8787 -e DB_DRIVER=postgres -e DATABASE_URL=postgres://... ashen-realm-api

# ---------- 1) 빌드: 서버 번들(dist/server.cjs) 생성 ----------
FROM node:22-alpine AS build
WORKDIR /app

# 의존성 설치(lockfile 고정)
COPY apps/server/package.json apps/server/package-lock.json ./apps/server/
COPY packages/core/package.json ./packages/core/
RUN cd apps/server && npm ci --no-audit --no-fund

# 서버 소스 + 공유 코어(packages/core/src) 복사 후 esbuild 번들
COPY apps/server/tsconfig.json ./apps/server/
COPY apps/server/src ./apps/server/src
COPY packages/core/src ./packages/core/src
RUN cd apps/server && npm run build && ls -lh dist/server.cjs

# ---------- 2) 실행: 프로덕션 의존성만 남긴 경량 이미지 ----------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787
WORKDIR /app/apps/server

COPY apps/server/package.json apps/server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/apps/server/dist/server.cjs ./dist/server.cjs

# 루트 권한 불필요
USER node
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.cjs"]
