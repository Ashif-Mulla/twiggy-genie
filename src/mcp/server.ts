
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
    userId: string
  ) {
    if (!userId) {
      throw new Error(
        "Authenticated user is required"
      );
    }

    const server = new McpServer({
      name: "twiggy-genie",
      version: "0.3.0",
    });

    registerCatalogueTools(server, userId);

    registerCartTools(server, userId);

    registerOrderTools(server, userId);

    registerPlacementTool(server, userId);

    registerOrderLifecycleTools(server, userId);

    return server;
  }
