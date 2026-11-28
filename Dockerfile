FROM node:24.22.3-alpine

RUN apk --no-cache add curl

# The npm bundled in the node base image can lag behind security fixes
# (undici, brace-expansion). The app runs npm at runtime, so keep it current.
RUN npm install -g npm@11.21.3 && npm cache clean --force

ENV PORT=80
ENV DB_EXPOSE_PORT=8080
ENV DB_PREFIX=/data/dbs/
ENV DB_LOG_FILE=/dev/null

ENV SECRET_DIRNAME=/data

WORKDIR /usr/src/app

COPY . .
RUN npm install --silent && \
    npm run build && \
    rm -rf node_modules && \
    npm install --production --silent && \
    npm cache clean --force && \
    mkdir -p /data/dbs

EXPOSE 80

CMD ["./Dockerstart.sh"]
