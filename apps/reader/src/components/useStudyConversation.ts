import { useEffect, useRef, useState } from "react";
import {
  appendChatMessage, listChatMessages, listLearningMemories, savePersonalMaterial,
  type PersonalChatMessage, type PersonalMaterial
} from "../lib/personalLibrary";
import { chatWithStudyAssistant, type ChatResult, type StudyChatInput } from "../lib/studyChatAssistant";

type Mode = StudyChatInput["mode"];
type Attempt = {
  user: PersonalChatMessage;
  mode: Mode;
  result?: ChatResult;
  reply?: PersonalChatMessage;
  material?: PersonalMaterial;
  savedMaterial?: PersonalMaterial;
};

function readSession(key: string) {
  try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
}

// The app owns this hook so changing tabs while a reply is in flight keeps
// both the conversation and its pending save alive.
export function useStudyConversation(visible: boolean) {
  const [messages, setMessages] = useState<PersonalChatMessage[]>([]);
  const [draft, setDraft] = useState(() => readSession("fly-view:chat-draft"));
  const [mode, setMode] = useState<Mode>(() => readSession("fly-view:chat-mode") === "chat" ? "chat" : "collect");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<PersonalMaterial>();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const running = useRef(false);
  const generation = useRef(0);
  const lastAttempt = useRef<Attempt | undefined>(undefined);

  useEffect(() => {
    try {
      sessionStorage.setItem("fly-view:chat-draft", draft);
      sessionStorage.setItem("fly-view:chat-mode", mode);
    } catch { /* The open conversation still works with storage disabled. */ }
  }, [draft, mode]);

  useEffect(() => {
    if (!visible || running.current) return;
    let active = true;
    const current = generation.current;
    void listChatMessages(80).then(history => {
      if (active && current === generation.current) setMessages(history);
    }).catch(e => {
      if (active && current === generation.current) setError(e.message);
    });
    return () => { active = false; };
  }, [visible]);

  async function send() {
    const content = draft.trim();
    if (!content || running.current) return;
    running.current = true;
    generation.current++;
    setBusy(true);
    setError("");
    setSaved(undefined);
    setSuggestions([]);
    const previous = lastAttempt.current;
    const user: PersonalChatMessage = previous?.user.content === content ? previous.user : {
      id: crypto.randomUUID(), role: "user", content, createdAt: new Date().toISOString()
    };
    const attempt: Attempt = previous?.user === user && previous.mode === mode ? previous : { user, mode };
    lastAttempt.current = attempt;
    try {
      await appendChatMessage(user);
      const history = await listChatMessages(80);
      setMessages(history);
      if (!attempt.result) {
        const memories = await listLearningMemories();
        attempt.result = await chatWithStudyAssistant({
          messages: history.map(({ role, content }) => ({ role, content })),
          memories: memories.filter(memory => memory.enabled).map(memory => memory.text),
          mode
        });
      }
      const { result } = attempt;
      const createdAt = new Date().toISOString();
      if (result.material && !attempt.savedMaterial) {
        attempt.material ??= { ...result.material, id: crypto.randomUUID(), createdAt, updatedAt: createdAt, revision: 1, source: "chat" };
        attempt.savedMaterial = await savePersonalMaterial(attempt.material);
      }
      attempt.reply ??= { id: crypto.randomUUID(), role: "assistant", content: result.reply, createdAt };
      await appendChatMessage(attempt.reply);
      setMessages(await listChatMessages(80));
      setSaved(attempt.savedMaterial);
      setSuggestions(result.memories?.map(memory => memory.text) ?? []);
      setDraft("");
      lastAttempt.current = undefined;
    } catch (e) {
      setError(e instanceof Error ? e.message : "这次发送未完成，请重试。");
    } finally {
      setBusy(false);
      running.current = false;
    }
  }

  return { messages, draft, setDraft, mode, setMode, busy, error, setError, saved, setSaved, suggestions, setSuggestions, send };
}
