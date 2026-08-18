### Stage 1: 构建前端静态资源
FROM node:20-alpine AS builder

WORKDIR /app

# 国内 npm 镜像，海外网络环境可删掉此行
RUN npm config set registry https://registry.npmmirror.com

COPY package.json package-lock.json* ./
RUN npm ci

COPY index.html tsconfig.json tsconfig.node.json vite.config.ts ./
COPY src ./src

RUN npm run build


### Stage 2: 用 nginx 托管静态文件，并把 /api 反代到后端
FROM nginx:1.27-alpine

# 移除 nginx 默认站点配置
RUN rm /etc/nginx/conf.d/default.conf

COPY nginx.conf /etc/nginx/conf.d/default.conf

# 把 builder 阶段产出的 dist 复制到 nginx 根目录
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
