import { handleMcpPost, handleMcpGet } from "../../src/mcp/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) { return handleMcpPost(request); }
export async function GET(request: Request) { return handleMcpGet(request); }
export const DELETE = GET;
