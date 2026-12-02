# Newest Node.js LTS (floating tag), Debian-based image instead of Alpine
FROM node:lts-slim

# Set working directory
WORKDIR /app

COPY package.json .

RUN npm install

COPY . .

# Expose port
EXPOSE 5173

# Start development server
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# Build the application with environment variables
# ARG VITE_API_BASE_URL
# ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
# RUN npm run build

# # Production stage
# FROM nginx:alpine

# # Copy built assets from build stage
# COPY --from=build /app/dist /usr/share/nginx/html

# # Copy nginx configuration
# COPY nginx.conf /etc/nginx/nginx.conf

# # Expose port
# EXPOSE 80

# # Start nginx
# CMD ["nginx", "-g", "daemon off;"] 