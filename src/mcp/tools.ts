
import {
    trackOrder,
    cancelOrder,
  } from "../commerce/orders";

  import {
    trackOrderInput,
    trackOrderOutput,
    cancelOrderInput,
    cancelOrderOutput,
  } from "./schemas";

import {
    placeOrder,
    confirmHighValueOrder,
  } from "../commerce/orders";

  import {
    placeOrderInput,
    placeOrderOutput,
  } from "./schemas";
import {
    previewOrder,
    OrderError,
  } from "../commerce/orders";

  import {
    ConfirmationError,
  } from "../commerce/confirmation";

  import {
    previewOrderInput,
    previewOrderOutput,
  } from "./schemas";

import {
    getCart,
    mutateCart,
    CartError,
  } from "../commerce/cart";

  import {
    addToCartInput,
    viewCartInput,
    cartToolOutput,
  } from "./schemas";
import type {
    McpServer,
  } from "@modelcontextprotocol/server";

  import {
    searchRestaurants,
  } from "../commerce/search";

  import {
    getRestaurantMenu,
  } from "../commerce/menu";

  import {
    getCommerceContext,
    McpToolError,
  } from "./context";

  import {
    searchRestaurantsInput,
    searchRestaurantsOutput,
    getMenuInput,
    getMenuOutput,
  } from "./schemas";

  // Standard MCP error response

  function toolError(error: unknown) {
    const result = error instanceof McpToolError
      ? {
          success: false,
          code: error.code,
          message: error.message,
        }
      : {
          success: false,
          code: "TOOL_EXECUTION_FAILED",
          message: "Unable to complete the request.",
        };

    return {
      isError: true,

      content: [
        {
          type: "text" as const,
          text: JSON.stringify(result),
        },
      ],
    };
  }

  export function registerCatalogueTools(
    server: McpServer,
    userId: string, shopping = false
  ) {
    // TOOL 1: search_restaurants

    server.registerTool(
      "search_restaurants",

      {
        title: "Search restaurants",

        description:
          "Find available restaurants and dishes in " +
          "the authenticated user's city. Filters by " +
          "budget in INR, cuisine, dish name, spice " +
          "level, allergens and estimated delivery time. " +
          "Permanent dietary and allergy restrictions " +
          "are always enforced. Empty results mean " +
          "no matching options were found.",

        inputSchema: searchRestaurantsInput,

        outputSchema: searchRestaurantsOutput,

        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },

      async (args) => {
        try {
          const {
            addressId,
            ...filters
          } = searchRestaurantsInput.parse(args);

          const context =
            await getCommerceContext(
              userId,
              addressId, shopping
            );

          const result =
            await searchRestaurants(
              context.profile,
              context.destination,
              filters
            );

          const output =
            searchRestaurantsOutput.parse({
              success: true,

              ...result,

              message:
                result.totalRestaurants === 0
                  ? "No restaurants match your constraints"
                  : "Matching restaurants found",
            });

          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return toolError(error);
        }
      }
    );

    // TOOL 2: get_menu

    server.registerTool(
      "get_menu",

      {
        title: "Get restaurant menu",

        description:
          "Retrieve available dishes from a restaurant " +
          "using its real catalogue ID. Applies the " +
          "authenticated user's dietary restrictions, " +
          "allergies, budget, spice preferences and " +
          "delivery deadline. Closed restaurants and " +
          "restaurants outside the user's city are rejected.",

        inputSchema: getMenuInput,

        outputSchema: getMenuOutput,

        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },

      async (args) => {
        try {
          const {
            restaurantId,
            addressId,
            ...filters
          } = getMenuInput.parse(args);

          const context =
            await getCommerceContext(
              userId,
              addressId, shopping
            );

          const result =
            await getRestaurantMenu(
              restaurantId,
              context.profile,
              context.destination,
              filters
            );

          if (!result.success) {
            throw new McpToolError(
              "Restaurant is unavailable or not found.",
              result.error
            );
          }

          const output =
            getMenuOutput.parse(result);

          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return toolError(error);
        }
      }
    );
  }



  function cartToolError(error: unknown) {
    if (error instanceof CartError) {
      return {
        isError: true,

        content: [
          {
            type: "text" as const,

            text: JSON.stringify({
              success: false,

              code: "CART_OPERATION_REJECTED",

              message: error.message,

              violations: error.violations,
            }),
          },
        ],
      };
    }

    return toolError(error);
  }

  export function registerCartTools(
    server: McpServer,
    userId: string, shopping = false, tokenVersion?: number
  ) {
    // TOOL 3: add_to_cart

    server.registerTool(
      "add_to_cart",

      {
        title: "Edit cart",

        description:
          "Add a real catalogue dish to the authenticated " +
          "user's cart. Use a dish ID returned by restaurant " +
          "search or menu retrieval. Quantity defaults to one. " +
          "All dietary, allergy, budget, restaurant availability " +
          "and delivery constraints are enforced by the backend. " +
          "Pass the original search budget, minSpiceLevel, maxEtaMinutes, allergens and addressId in constraints when adding or setting. Searches are read-only and do not persist filters. " +
          "Existing cart constraints cannot be weakened. " +
          "Modes: add increments, set replaces quantity (zero removes), remove deletes a line, clear empties the cart. " +
          "Editing does not place an order. " +
          "If rejected, the existing cart remains unchanged.",

        inputSchema: addToCartInput,

        outputSchema: cartToolOutput,

        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },

      async (args) => {
        try {
          const input = addToCartInput.parse(args);

          if (input.mode !== "clear" && !input.dishId) {
            throw new CartError("Dish ID required", 400);
          }
          if (input.mode === "add" && input.quantity === 0) {
            throw new CartError("Add quantity must be positive", 400);
          }
          const cart = await mutateCart(userId,
            input.mode === "clear" ? { action: "clear" } :
            input.mode === "remove" || (input.mode === "set" && input.quantity === 0)
              ? { action: "remove", dishId: input.dishId! }
              : { action: input.mode === "set" ? "update" : "add", dishId: input.dishId!, quantity: input.quantity, constraints: input.constraints },
            input.expectedVersion, shopping ? "shopping" : "strict", tokenVersion
          );

          const output = cartToolOutput.parse({
            success: true,

            cart,

            message:
              "Cart updated. No order has been placed.",
          });

          return {
            content: [
              {
                type: "text" as const,

                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return cartToolError(error);
        }
      }
    );

    // TOOL 4: view_cart

    server.registerTool(
      "view_cart",

      {
        title: "View shopping cart",

        description:
          "View the authenticated user's current cart, " +
          "including dishes, quantities, total price in INR, " +
          "remaining safety constraints, delivery estimate " +
          "and validation status. This tool does not modify " +
          "the cart or place an order.",

        inputSchema: viewCartInput,

        outputSchema: cartToolOutput,

        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },

      async () => {
        try {
          const cart = await getCart(userId);

          const output = cartToolOutput.parse({
            success: true,

            cart,

            message:
              cart.items.length === 0
                ? "Your cart is empty."
                : "Current cart retrieved.",
          });

          return {
            content: [
              {
                type: "text" as const,

                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return cartToolError(error);
        }
      }
    );
  }




  function orderToolError(error: unknown) {
    if (
      error instanceof OrderError ||
      error instanceof ConfirmationError
    ) {
      return {
        isError: true,

        content: [
          {
            type: "text" as const,

            text: JSON.stringify({
              success: false,

              code: error.code,

              message: error.message,

              violations:
                error instanceof OrderError
                  ? error.violations
                  : [],
            }),
          },
        ],
      };
    }

    return cartToolError(error);
  }

  export function registerOrderTools(
    server: McpServer,
    userId: string
  ) {
    // TOOL 5: preview_order

    server.registerTool(
      "preview_order",

      {
        title: "Preview order",

        description:
          "Generate a validated order preview for the " +
          "authenticated user's current cart. Returns " +
          "the items, quantities, total price in INR, " +
          "delivery estimate and a single-use confirmation " +
          "token that expires in five minutes. " +
          "Show the preview to the user before requesting " +
          "explicit approval. Orders above INR 2000 " +
          "require additional confirmation. " +
          "This tool never places an order.",

        inputSchema: previewOrderInput,

        outputSchema: previewOrderOutput,

        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },

      async () => {
        try {
          const result = await previewOrder(userId);

          const output = previewOrderOutput.parse({
            success: true,

            ...result,

            expiresAt: new Date(
              result.expiresAt
            ).toISOString(),
          });

          return {
            content: [
              {
                type: "text" as const,

                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return orderToolError(error);
        }
      }
    );
  }


  export function registerPlacementTool(
    server: McpServer,
    userId: string
  ) {
    server.registerTool(
      "place_order",

      {
        title: "Confirm and place order",

        description:
          "Place an order using a valid confirmation ID " +
          "obtained from preview_order. " +
          "The client MUST display the exact order preview " +
          "and obtain explicit human approval before calling " +
          "this tool. Never infer approval from the initial " +
          "food request. For orders above INR 2000, first " +
          "use action confirm_high_value after user approval. " +
          "Display the updated preview and obtain a second " +
          "explicit approval before using action place with " +
          "the new confirmation ID. Confirmation IDs are " +
          "single-use, user-bound and expire in five minutes.",

        inputSchema: placeOrderInput,

        outputSchema: placeOrderOutput,

        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },

      async (args) => {
        try {
          const input = placeOrderInput.parse(args);

          if (input.action === "confirm_high_value") {
            const result = await confirmHighValueOrder(
              userId,
              input.confirmationId,
              input.approved
            );

            const output = placeOrderOutput.parse({
              success: true,

              ...result,

              expiresAt: new Date(
                result.expiresAt
              ).toISOString(),
            });

            return {
              content: [
                {
                  type: "text" as const,

                  text: JSON.stringify(output),
                },
              ],

              structuredContent: output,
            };
          }

          const result = await placeOrder(
            userId,
            input.confirmationId,
            input.approved
          );

          const output = placeOrderOutput.parse({
            success: true,

            ...result,

            placedAt: new Date(
              result.placedAt
            ).toISOString(),

            dispatchAt: new Date(
              result.dispatchAt
            ).toISOString(),

            etaAt: new Date(
              result.etaAt
            ).toISOString(),

            requiresUserConsent: false,

            requiresAdditionalConfirmation: false,
          });

          return {
            content: [
              {
                type: "text" as const,

                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return orderToolError(error);
        }
      }
    );
  }




  export function registerOrderLifecycleTools(
    server: McpServer,
    userId: string
  ) {
    // TOOL 7: track_order

    server.registerTool(
      "track_order",

      {
        title: "Track order",

        description:
          "Track an existing order belonging to the " +
          "authenticated user. Returns the current " +
          "order status, estimated remaining delivery " +
          "time, status history, ordered dishes and " +
          "whether cancellation is still available. " +
          "Delivery progress is simulated. " +
          "Orders belonging to other users cannot " +
          "be accessed.",

        inputSchema: trackOrderInput,

        outputSchema: trackOrderOutput,

        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },

      async (args) => {
        try {
          const input = trackOrderInput.parse(args);

          const result = await trackOrder(
            userId,
            input.orderId
          );

          const output = trackOrderOutput.parse({
            success: true,

            ...result,
          });

          return {
            content: [
              {
                type: "text" as const,

                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return orderToolError(error);
        }
      }
    );

    // TOOL 8: cancel_order

    server.registerTool(
      "cancel_order",

      {
        title: "Cancel order",

        description:
          "Cancel an existing order belonging to the " +
          "authenticated user. Only call this tool " +
          "after the user explicitly requests cancellation. " +
          "Cancellation is allowed only before dispatch. " +
          "Delivered, dispatched, previously cancelled " +
          "and other users' orders cannot be cancelled. " +
          "Use track_order to check cancellation " +
          "availability before calling this tool.",

        inputSchema: cancelOrderInput,

        outputSchema: cancelOrderOutput,

        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },

      async (args) => {
        try {
          const input = cancelOrderInput.parse(args);

          const result = await cancelOrder(
            userId,
            input.orderId
          );

          const output = cancelOrderOutput.parse({
            success: true,

            ...result,
          });

          return {
            content: [
              {
                type: "text" as const,

                text: JSON.stringify(output),
              },
            ],

            structuredContent: output,
          };
        } catch (error) {
          return orderToolError(error);
        }
      }
    );
  }
