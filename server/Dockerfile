FROM node:22-alpine

WORKDIR /app
COPY server/index.js ./index.js

RUN addgroup -S appgroup && adduser -S appuser -G appgroup \
  && mkdir -p /data && chown appuser:appgroup /data

USER appuser
ENV PORT=8787
ENV DATA_DIR=/data
EXPOSE 8787

CMD ["node", "index.js"]
