FROM node:24.23.0-alpine

# get-product-name shells out to curl for some sites (Best Buy, Lowe's).
RUN apk --no-cache add curl

ENV PORT=80
ENV DB_EXPOSE_PORT=8080
ENV DB_PREFIX=/data/dbs/
ENV DB_LOG_FILE=/dev/null

ENV SECRET_DIRNAME=/data

# npm is only needed to build. The runtime auto-update of get-product-name
# (src/manager.js) is turned off, so npm and its bundled tar can be removed
# from the final image. Scraper updates ship through Dependabot and releases.
ENV UPDATE_GPD=false

WORKDIR /usr/src/app

COPY . .
RUN npm install --silent && \
    npm run build && \
    rm -rf node_modules && \
    npm install --production --silent && \
    npm cache clean --force && \
    mkdir -p /data/dbs && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

EXPOSE 80

CMD ["./Dockerstart.sh"]
