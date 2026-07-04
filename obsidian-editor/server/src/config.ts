export interface ServerConfig {
  port: number;
  vaultRoot: string;
  token?: string;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const vaultRoot = env.OBSIDIAN_VAULT_ROOT;
  if (!vaultRoot) {
    throw new Error("OBSIDIAN_VAULT_ROOT is required");
  }

  const port = parsePort(env.PORT);
  const token = env.VAULT_API_TOKEN && env.VAULT_API_TOKEN.length > 0 ? env.VAULT_API_TOKEN : undefined;

  return {
    port,
    vaultRoot,
    token,
  };
}

function parsePort(value: string | undefined): number {
  if (value === undefined || value === "") {
    return 8788;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return port;
}
