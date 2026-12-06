import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createStrideLensMcpServer } from '../api/_lib/mcpServer.js';

async function main() {
  const server = createStrideLensMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('StrideLens MCP stdio server running');
}

main().catch((err) => {
  console.error('Fatal MCP server error:', err);
  process.exit(1);
});
