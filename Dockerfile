FROM node:22-alpine AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/index.html web/vite.config.js web/tsconfig.json ./
COPY web/src/ src/
COPY sample/enrolments_sample.csv /app/sample/enrolments_sample.csv
RUN npm run build

FROM php:8.4-cli-alpine
RUN apk add --no-cache libpq \
    && apk add --no-cache --virtual .build-deps $PHPIZE_DEPS postgresql-dev \
    && docker-php-ext-install pdo_pgsql \
    && apk del .build-deps \
    && php -r 'exit(extension_loaded("pdo_pgsql") && extension_loaded("mbstring") ? 0 : 1);'
WORKDIR /app
COPY bin/ bin/
COPY public/ public/
COPY src/ src/
COPY sample/ sample/
COPY --from=web /app/web/dist/ web/dist/
RUN mkdir var && chown www-data:www-data var
USER www-data
EXPOSE 8080
CMD ["sh", "-c", "php bin/sync create-schema && exec php -d memory_limit=128M -d display_errors=0 -d upload_max_filesize=128M -d post_max_size=130M -d max_execution_time=300 -S 0.0.0.0:8080 -t web/dist public/index.php"]
