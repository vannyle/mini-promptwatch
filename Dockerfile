FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Building does not touch the database: every page reads data at request time.
RUN DATABASE_URL=postgres://build:build@localhost:5432/build npm run build
EXPOSE 3000
CMD ["npm", "run", "start:docker"]
