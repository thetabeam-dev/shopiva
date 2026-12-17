import type { Request, Response } from "express";
import {
  listFlowCategories,
  subcategoriesForCategory,
  subcategoryTitle,
  type FlowOption,
} from "./flowCatalog.js";
import { decryptFlowRequest, encryptFlowResponse, type EncryptedFlowRequest } from "./flows.js";

export type FlowExchangeBody = {
  action?: string;
  screen?: string;
  flow_token?: string;
  shopping_option?: string;
  data?: Record<string, unknown>;
};

type Catalog = {
  categories: () => Promise<FlowOption[]>;
  subcategories: typeof subcategoriesForCategory;
};

const databaseCatalog: Catalog = {
  categories: listFlowCategories,
  subcategories: subcategoriesForCategory,
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function errorScreen(screen: string, message: string): Record<string, unknown> {
  return { screen, data: { error_message: message } };
}

export async function handleFlowDataExchange(
  body: FlowExchangeBody,
  catalog: Catalog = databaseCatalog,
): Promise<Record<string, unknown>> {
  if (body.action === "ping") return { data: { status: "active" } };

  const token = text(body.flow_token);
  const secret = process.env.WHATSAPP_FLOW_TOKEN_SECRET?.trim();
  const tokenOk = Boolean(token) && (!secret || token === secret || token.startsWith("shop-"));
  if (!tokenOk) {
    return errorScreen(body.screen || "CATEGORY_SELECTION", "This shopping session is not valid.");
  }

  const action = body.action ?? "";
  const data = body.data ?? {};
  const payloadAction = text(data.action) || action;
  const shoppingOption = text(data.shopping_option) || text(body.shopping_option);
  const categoryId = text(data.category_id);
  const selectedSubcategory = text(data.subcategory_id);

  if (payloadAction === "SELECT_SHOPPING_METHOD") {
    if (shoppingOption === "SEARCH") {
      console.info(JSON.stringify({
        event: "whatsapp.flow_navigation",
        shoppingOption,
        screen: "SEARCH_PRODUCTS",
      }));
      return { screen: "SEARCH_PRODUCTS", data: {} };
    }
    if (shoppingOption === "CATEGORY") {
      try {
        const categories = await catalog.categories();
        console.info(JSON.stringify({
          event: "whatsapp.flow_navigation",
          shoppingOption,
          screen: "CATEGORY_SELECTION",
          categories: categories.length,
        }));
        return { screen: "CATEGORY_SELECTION", data: { categories } };
      } catch (error) {
        console.error(JSON.stringify({
          event: "whatsapp.flow_categories_failed",
          error: error instanceof Error ? error.message : "category lookup failed",
        }));
        return errorScreen("WELCOME", "Categories are unavailable right now.");
      }
    }
    console.info(JSON.stringify({
      event: "whatsapp.flow_navigation",
      shoppingOption: shoppingOption || null,
      screen: "WELCOME",
    }));
    return errorScreen("WELCOME", "Choose search or shop by category.");
  }

  if (action === "BACK" || action === "INIT" || (!categoryId && action !== "data_exchange")) {
    const categories = await catalog.categories();
    return { screen: "CATEGORY_SELECTION", data: { categories } };
  }

  if (!categoryId) {
    const categories = await catalog.categories();
    return { screen: "CATEGORY_SELECTION", data: { categories } };
  }

  const category = await catalog.subcategories(categoryId);
  if (!category) {
    return errorScreen("CATEGORY_SELECTION", "That category is not available.");
  }
  if (category.subcategories.length === 0) {
    return errorScreen("CATEGORY_SELECTION", "This category has no product types yet.");
  }

  if (selectedSubcategory) {
    const title = subcategoryTitle(category.subcategories, selectedSubcategory);
    if (!title) {
      return {
        screen: "SUBCATEGORY_SELECTION",
        data: {
          category_id: category.categoryId,
          category_name: category.categoryName,
          subcategories: category.subcategories,
          error_message: "Choose a product type from the list.",
        },
      };
    }
  }

  return {
    screen: "SUBCATEGORY_SELECTION",
    data: {
      category_id: category.categoryId,
      category_name: category.categoryName,
      subcategories: category.subcategories,
    },
  };
}

export async function WhatsAppFlowDataController(request: Request, response: Response): Promise<void> {
  try {
    const decrypted = decryptFlowRequest(request.body as EncryptedFlowRequest);
    const body = (decrypted.decryptedBody ?? {}) as FlowExchangeBody;
    const data = body.data ?? {};
    console.info(JSON.stringify({
      event: "whatsapp.flow_request",
      action: body.action ?? null,
      payloadAction: typeof data.action === "string" ? data.action : null,
      shoppingOption: typeof data.shopping_option === "string" ? data.shopping_option : body.shopping_option ?? null,
    }));
    const flowResponse = await handleFlowDataExchange(body);
    console.info(JSON.stringify({
      event: "whatsapp.flow_response",
      screen: flowResponse.screen ?? null,
      dataKeys: flowResponse.data && typeof flowResponse.data === "object"
        ? Object.keys(flowResponse.data as Record<string, unknown>)
        : [],
    }));
    const encrypted = encryptFlowResponse(
      flowResponse,
      decrypted.aesKey,
      decrypted.initialVector,
    );
    response.status(200).type("text/plain").send(encrypted);
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_exchange_failed",
      error: error instanceof Error ? error.message : "decrypt failed",
    }));
    response.sendStatus(421);
  }
}
