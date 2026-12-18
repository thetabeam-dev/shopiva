export const COMMANDS = [
  "shop",
  "orders",
  "track",
  "help",
  "returns",
  "payments",
  "support",
  "about",
  "faqs",
] as const;

export type CommandName = (typeof COMMANDS)[number];

export type Intent =
  | { type: "command"; command: CommandName; argument: string }
  | { type: "search"; query: string }
  | { type: "product"; id: string }
  | { type: "confirm"; id: string }
  | { type: "greeting" }
  | { type: "order_status" }
  | { type: "payment" }
  | { type: "help" }
  | { type: "fallback" };

const BUY = /\b(?:buy|looking for|search|find|show me|i want|i need)\b/i;
const ORDER = /\b(?:where is my order|track(?:ing)?|order status|my order)\b/i;
const PAY = /\b(?:how do i (?:make |do )?pay|payment|paystack|checkout)\b/i;
const HELP = /\b(?:i need help|help me|support)\b/i;
const HELLO = /^(?:hi|hello|hey|good morning|good afternoon|good evening)\b/i;

export function interpretText(input: string): Intent {
  const text = input.trim();
  if (!text) return { type: "fallback" };

  const command = text.match(/^\/([a-z]+)(?:\s+([\s\S]+))?$/i);
  if (command) {
    const name = command[1]?.toLowerCase();
    const argument = command[2]?.trim() ?? "";
    if (name && (COMMANDS as readonly string[]).includes(name)) {
      return { type: "command", command: name as CommandName, argument };
    }
    return { type: "fallback" };
  }

  if (HELLO.test(text)) return { type: "greeting" };
  if (ORDER.test(text)) return { type: "order_status" };
  if (PAY.test(text)) return { type: "payment" };
  if (HELP.test(text)) return { type: "help" };

  if (BUY.test(text)) {
    let query = text;
    let previous = "";
    while (query !== previous) {
      previous = query;
      query = query
        .replace(BUY, " ")
        .replace(/\b(?:a|an|some|the|to|for|i)\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
    }
    query = query.replace(/[?.!]+$/g, "").trim();
    if (query.length >= 2) return { type: "search", query };
  }

  return { type: "fallback" };
}

export function interpretReplyId(id: string, title: string): Intent {
  if (id.startsWith("confirm:")) {
    return { type: "confirm", id: id.slice("confirm:".length) };
  }
  if (id.startsWith("product:")) {
    return { type: "product", id: id.slice("product:".length) };
  }
  if (id.startsWith("cmd:")) {
    return interpretText(`/${id.slice(4)}`);
  }
  const fromTitle = interpretText(title);
  if (fromTitle.type !== "fallback") return fromTitle;
  return interpretText(title.startsWith("/") ? title : `/${title}`);
}
