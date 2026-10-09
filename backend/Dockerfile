FROM python:3.10-slim

WORKDIR /app

# 换国内 apt 镜像（按需可保留，否则注释掉）
# RUN sed -i 's/deb.debian.org/mirrors.tuna.tsinghua.edu.cn/g' /etc/apt/sources.list.d/debian.sources \
#  && apt-get update \
#  && apt-get install -y --no-install-recommends build-essential libxml2-dev libxslt1-dev \
#  && rm -rf /var/lib/apt/lists/*

# lxml 需要编译头文件；不加也行，slim 能装 prebuilt wheel，但编译环境留着更稳
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential libxml2-dev libxslt1-dev \
 && rm -rf /var/lib/apt/lists/*

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY sample.pdm ./sample.pdm

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
