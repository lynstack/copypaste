/**
 * The secrets a host keeps out of its image and its repository: every .env file but the
 * example, and keys, at any depth (realtime/.env holds the server secret). As the workspace's own
 * .dockerignore says them (ignore-files.test.ts compares).
 */
export const SECRET_PATTERNS = ["**/.env*", "!**/.env.example", "**/*.pem"] as const;

/** .dockerignore of a standalone host: its secrets, and what is installed or built. */
export function standaloneDockerignore(): string {
  return `# Secrets stay out of the image: \`next build\` copies any .env it finds into the standalone server.
${SECRET_PATTERNS.join("\n")}
**/.vercel
.git
**/.next
**/node_modules
**/*.tsbuildinfo
`;
}

/** .gitignore of a standalone host: its secrets, and what installing and building leave. */
export function gitignore(): string {
  return `# Secrets: README.md puts them in .env.local (and .env for Docker).
${SECRET_PATTERNS.join("\n")}
# What installing, building and deploying leave.
node_modules
.next
.vercel
*.tsbuildinfo
next-env.d.ts
`;
}
