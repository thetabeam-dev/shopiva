"use client";

/**
 * Home Chatbot Component
 *
 * Floating help assistant for the homepage. It answers from the FAQ content
 * (no external service or API key needed), offers quick-reply questions, and
 * points people to Contact Us when it cannot find an answer.
 *
 * Uses namespaced `home-chat-*` classes and <div>/<button> elements because
 * the shared entrepreneur layout styles bare `main section`, `h2`, etc.
 *
 * @module components/home/HomeChatbot
 */

import React, { useEffect, useRef, useState } from "react";
import { FAQ_ITEMS } from "./faqData";

// ============================================================================
// CONSTANTS
// ============================================================================

const BOT_NAME = "DeeDyte Assistant";
const CONTACT_PATH = "/contact";
const REPLY_DELAY_MS = 450;
const MIN_MATCH_SCORE = 2;
const QUICK_REPLY_COUNT = 4;

const WELCOME_MESSAGE =
  "Hi! I can answer questions about orders, escrow payments, delivery, disputes and selling on DeeDyte. What would you like to know?";

const FALLBACK_MESSAGE =
  "I'm not sure about that one yet. You can pick one of the questions below, or reach our team through Contact Us and we'll help.";

const GREETING_REPLY = "Hello! How can I help you today?";
const THANKS_REPLY = "You're welcome! Anything else I can help with?";

const GREETING_PATTERN = /^(hi|hello|hey|good (morning|afternoon|evening)|howdy)\b/i;
const THANKS_PATTERN = /\b(thanks|thank you|cheers)\b/i;

/** Words ignored when matching a message to a FAQ entry */
const STOP_WORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "do", "does", "did", "i", "my", "me", "we", "you",
  "your", "to", "of", "in", "on", "for", "and", "or", "it", "if", "can", "how", "what", "when",
  "where", "why", "will", "with", "that", "this", "be", "have", "has", "need", "want", "get",
  "work", "about", "tell", "please", "there", "much", "long",
]);

/** Common phrasing mapped onto the words used in the FAQ answers */
const SYNONYMS = {
  pay: "escrow",
  payment: "escrow",
  money: "escrow",
  safe: "escrow",
  secure: "escrow",
  refund: "dispute",
  complaint: "dispute",
  scam: "dispute",
  fraud: "dispute",
  problem: "dispute",
  issue: "dispute",
  claim: "dispute",
  buy: "order",
  purchase: "order",
  checkout: "order",
  shipping: "delivery",
  deliver: "delivery",
  delivered: "delivery",
  pickup: "delivery",
  seller: "vendor",
  merchant: "vendor",
  shop: "vendor",
  sell: "selling",
  store: "selling",
  register: "selling",
  message: "chat",
  talk: "chat",
  contact: "chat",
};

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Lowercases text and reduces it to meaningful, synonym-normalised tokens
 * @param {string} text
 * @returns {string[]}
 */
function tokenize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1)
    .map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word))
    .filter((word) => !STOP_WORDS.has(word))
    .map((word) => SYNONYMS[word] ?? word);
}

/** Pre-tokenised FAQ entries, built once */
const INDEXED_FAQ = FAQ_ITEMS.map((item) => ({
  item,
  questionTokens: new Set(tokenize(item.question)),
  answerTokens: new Set(tokenize(item.answer)),
}));

/**
 * Finds the best matching FAQ answer for a message
 * @param {string} message
 * @returns {{ question: string, answer: string } | null}
 */
function findAnswer(message) {
  const tokens = new Set(tokenize(message));
  if (!tokens.size) return null;

  let best = null;
  let bestScore = 0;
  for (const entry of INDEXED_FAQ) {
    let score = 0;
    tokens.forEach((token) => {
      if (entry.questionTokens.has(token)) score += 2;
      else if (entry.answerTokens.has(token)) score += 1;
    });
    if (score > bestScore) {
      bestScore = score;
      best = entry.item;
    }
  }
  return bestScore >= MIN_MATCH_SCORE ? best : null;
}

/**
 * Builds the bot reply for a user message
 * @param {string} message
 * @returns {{ text: string, showContact?: boolean }}
 */
function buildReply(message) {
  const text = message.trim();
  if (GREETING_PATTERN.test(text) && text.split(/\s+/).length <= 3) {
    return { text: GREETING_REPLY };
  }
  if (THANKS_PATTERN.test(text)) return { text: THANKS_REPLY };

  const match = findAnswer(text);
  if (match) return { text: match.answer };
  return { text: FALLBACK_MESSAGE, showContact: true };
}

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @returns {JSX.Element} Floating chat launcher and panel
 */
export default function HomeChatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [messages, setMessages] = useState([{ id: 0, from: "bot", text: WELCOME_MESSAGE }]);
  const nextId = useRef(1);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const replyTimer = useRef(null);

  // ============================================================================
  // EFFECTS
  // ============================================================================

  /** Keep the newest message in view */
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, isTyping, isOpen]);

  /** Focus the input on open and close on Escape */
  useEffect(() => {
    if (!isOpen) return undefined;
    inputRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  /** Clear any pending reply on unmount */
  useEffect(() => () => clearTimeout(replyTimer.current), []);

  // ============================================================================
  // HANDLERS
  // ============================================================================

  /**
   * Adds the user's message and schedules the bot reply
   * @param {string} rawText
   */
  const sendMessage = (rawText) => {
    const text = rawText.trim();
    if (!text || isTyping) return;

    const userMessage = { id: nextId.current++, from: "user", text };
    setMessages((current) => [...current, userMessage]);
    setDraft("");
    setIsTyping(true);

    replyTimer.current = setTimeout(() => {
      const reply = buildReply(text);
      setMessages((current) => [
        ...current,
        { id: nextId.current++, from: "bot", text: reply.text, showContact: reply.showContact },
      ]);
      setIsTyping(false);
    }, REPLY_DELAY_MS);
  };

  /** @param {React.FormEvent} event */
  const handleSubmit = (event) => {
    event.preventDefault();
    sendMessage(draft);
  };

  // ============================================================================
  // RENDER HELPERS
  // ============================================================================

  /**
   * Renders a chat bubble
   * @param {{ id: number, from: "bot" | "user", text: string, showContact?: boolean }} message
   */
  const renderMessage = (message) => (
    <div key={message.id} className={`home-chat-row is-${message.from}`}>
      <div className="home-chat-bubble">
        {message.text}
        {message.showContact ? (
          <a className="home-chat-contact" href={CONTACT_PATH}>
            Contact Us
          </a>
        ) : null}
      </div>
    </div>
  );

  /**
   * Renders a quick-reply chip
   * @param {{ question: string }} item
   */
  const renderQuickReply = (item) => (
    <button
      key={item.question}
      type="button"
      className="home-chat-chip"
      disabled={isTyping}
      onClick={() => sendMessage(item.question)}
    >
      {item.question}
    </button>
  );

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className="home-chat">
      {isOpen && (
        <div className="home-chat-panel" role="dialog" aria-label={BOT_NAME}>
          <div className="home-chat-header">
            <span className="home-chat-avatar" aria-hidden="true">
              D
            </span>
            <div className="home-chat-title">
              <b>{BOT_NAME}</b>
              <span>Ask about orders, payments and disputes</span>
            </div>
            <button
              type="button"
              className="home-chat-close"
              aria-label="Close chat"
              onClick={() => setIsOpen(false)}
            >
              &times;
            </button>
          </div>

          <div className="home-chat-messages" ref={listRef} aria-live="polite">
            {messages.map(renderMessage)}
            {isTyping && (
              <div className="home-chat-row is-bot">
                <div className="home-chat-bubble home-chat-typing" aria-label="Assistant is typing">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
          </div>

          <div className="home-chat-chips">
            {FAQ_ITEMS.slice(0, QUICK_REPLY_COUNT).map(renderQuickReply)}
          </div>

          <form className="home-chat-form" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              className="home-chat-input"
              type="text"
              value={draft}
              maxLength={200}
              placeholder="Type your question..."
              aria-label="Type your question"
              onChange={(event) => setDraft(event.target.value)}
            />
            <button
              type="submit"
              className="home-chat-send"
              aria-label="Send message"
              disabled={!draft.trim() || isTyping}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                style={{ display: "block" }}
              >
                <path d="M22 2L11 13" />
                <path d="M22 2l-7 20-4-9-9-4 20-7z" />
              </svg>
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        className="home-chat-launcher"
        aria-label={isOpen ? "Close chat" : "Open chat"}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{ display: "block" }}
        >
          {isOpen ? (
            <path d="M6 6l12 12M18 6L6 18" />
          ) : (
            <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.6-.8L3 21l1.9-5.4A8.4 8.4 0 1 1 21 11.5z" />
          )}
        </svg>
      </button>
    </div>
  );
}
