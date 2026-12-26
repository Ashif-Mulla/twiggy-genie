
import { registerGroupTools } from "../groups/register";
import { registerDiscovery } from "../discovery/register";
import {
    McpServer,
  } from "@modelcontextprotocol/server";

  import {
    registerCatalogueTools,
    registerCartTools,
    registerOrderTools,
    registerPlacementTool,
    registerOrderLifecycleTools,
  } from "./tools";

  export function createTwiggyMcpServer(
    userId: string, shopping = false, tokenVersion?: number
  ) {
    if (!userId) {
      throw new Error(
        "Authenticated user is required"
      );
    }

    const server = new McpServer({
      name: "twiggy-genie",
      version: "0.9.0",
    });

    registerCatalogueTools(server, userId, shopping);

    registerCartTools(server, userId, shopping, tokenVersion);

    registerOrderTools(server, userId);

    registerPlacementTool(server, userId);

    registerOrderLifecycleTools(server, userId);

    registerDiscovery(server,userId,shopping);
    registerGroupTools(server,userId);
    return server;
  }
