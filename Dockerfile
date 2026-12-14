FROM node:22-bookworm-slim
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY index.html app.js runtime.js style.css agents.mjs server.mjs ./
COPY engine.mjs queue.mjs errors.mjs quota.mjs template-snapshot.mjs home-ideas.txt check.mjs frame-html.mjs acceptance.mjs project-contract.mjs ./
COPY src/api/ ./src/api/
COPY src/agent/ ./src/agent/
COPY src/web/ ./src/web/
COPY dist/ ./dist/
COPY assets/ ./assets/
USER node
ENV DB=/data/studio.db BIND=0.0.0.0
EXPOSE 3000 4000
CMD ["node","server.mjs"]
