import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  deleteChat as deleteChatRequest,
  factCheckAnswer as requestFactCheck,
  getChats,
  importLocalChats,
  renameChat,
  sendMessage,
} from './service/chat.api';

const STORAGE_KEY = 'syntra-chat-history';
const THEME_STORAGE_KEY = 'syntra-theme';
const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;
const DOCUMENT_EXTENSIONS = /\.(pdf|docx|txt)$/i;

function prepareMarkdown(content) {
  let markdown = content
    .replace(
      /(^|[\s([{])\*([^*\n]+)\*\*(?=$|[\s.,!?;:)])/gm,
      '$1**$2**',
    )
    .replace(
      /(^|[\s([{])\*\*([^*\n]+)\*(?=$|[\s.,!?;:)])/gm,
      '$1**$2**',
    );

  const outsideCode = markdown
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, '')
    .replace(/`+[^`\n]*`+/g, '')
    .split('\n')
    .map((line) => line.replace(/^ {0,3}[*+-]\s+/, ''))
    .join('\n');

  if ((outsideCode.match(/(?<!\\)\*\*/g)?.length ?? 0) % 2 === 1) {
    markdown += '**';
  }
  if ((outsideCode.match(/(?<!\\)(?<!\*)\*(?!\*)/g)?.length ?? 0) % 2 === 1) {
    markdown += '*';
  }

  return markdown;
}

const markdownComponents = {
  a: ({ children, href, title }) => (
    <a href={href} title={title} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  blockquote: ({ children }) => <blockquote>{children}</blockquote>,
  code: ({ children, className }) => (
    <code className={className ? `markdown-code-block ${className}` : undefined}>
      {children}
    </code>
  ),
  h1: ({ children }) => <h1>{children}</h1>,
  h2: ({ children }) => <h2>{children}</h2>,
  h3: ({ children }) => <h3>{children}</h3>,
  hr: () => <hr />,
  img: ({ src, alt, title }) => <img src={src} alt={alt ?? ''} title={title} />,
  ol: ({ children }) => <ol>{children}</ol>,
  p: ({ children }) => <p>{children}</p>,
  pre: ({ children }) => <pre>{children}</pre>,
  table: ({ children }) => (
    <div className="markdown-table-scroll">
      <table>{children}</table>
    </div>
  ),
  ul: ({ children }) => <ul>{children}</ul>,
};

function MarkdownContent({ content, isDark }) {
  return (
    <div className={`markdown-content ${isDark ? 'markdown-content--dark' : 'markdown-content--light'}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {prepareMarkdown(content)}
      </ReactMarkdown>
    </div>
  );
}

function loadChats() {
  try {
    const storedChats = window.localStorage.getItem(STORAGE_KEY);
    const parsedChats = storedChats ? JSON.parse(storedChats) : [];

    return Array.isArray(parsedChats)
      ? parsedChats
          .filter(
            (chat) =>
              typeof chat.id === 'string' &&
              typeof chat.title === 'string' &&
              Array.isArray(chat.messages) &&
              chat.incognito !== true,
          )
          .map((chat) => ({ ...chat, localOnly: chat.localOnly ?? true }))
      : [];
  } catch (error) {
    console.error('Unable to load chat history from local storage.', error);
    return [];
  }
}

function loadTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch (error) {
    console.error('Unable to load theme preference.', error);
    return 'dark';
  }
}

function NewChatIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5">
      <path
        d="M12 5v14m-7-7h14"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4">
      <path
        d="M12 19V5m-6 6 6-6 6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const suggestions = [
  { title: 'Write something', prompt: 'Help me write a clear, thoughtful message about ' },
  { title: 'Learn something', prompt: 'Explain a topic to me in a simple way: ' },
  { title: 'Get inspired', prompt: 'Give me some creative ideas for ' },
];

const codingSuggestions = [
  {
    title: 'Generate code',
    description: 'Build a function or feature',
    prompt: 'Write code for [describe what you need]. Use [language/framework], explain important choices, and include a usage example:\n\n',
  },
  {
    title: 'Debug errors',
    description: 'Find and fix a bug',
    prompt: 'Help me debug this code. Explain the likely cause, suggest a fix, and call out any assumptions:\n\n',
  },
  {
    title: 'Explain code',
    description: 'Understand what a snippet does',
    prompt: 'Explain this code step by step, including its purpose and any important edge cases:\n\n',
  },
  {
    title: 'Convert code',
    description: 'Translate code to another language',
    prompt: 'Convert the following code from [source language] to [target language]. Preserve its behavior and explain any important differences:\n\n',
  },
  {
    title: 'Generate project structure',
    description: 'Plan folders and key files',
    prompt: 'Create a project structure for [describe your project] using [language/framework]. Show the directory tree, explain the key files, and include setup and run instructions.',
  },
];

const documentActions = [
  {
    label: 'Summarize',
    prompt: 'Summarize the attached document by section. Include its main ideas, conclusions, and important details.',
  },
  {
    label: 'Extract key info',
    prompt: 'Extract the important information from the attached document. List key facts, dates, names, figures, requirements, and action items. Preserve exact details and do not infer anything that is not stated.',
  },
];

const studySuggestions = [
  {
    title: 'Study a topic',
    description: 'Get a structured guide with practice questions',
    prompt: 'Create a study guide for [topic].',
  },
  {
    title: 'Learn the basics',
    description: 'Start with a beginner-friendly explanation',
    prompt: 'Teach me the fundamentals of [topic].',
  },
  {
    title: 'Prepare for an exam',
    description: 'Review key ideas and likely questions',
    prompt: 'Help me prepare for an exam on [topic].',
  },
];

export default function Dashboard() {
  const [chats, setChats] = useState(loadChats);
  const initialChatIds = useRef(new Set(chats.map((chat) => chat.id)));
  const [activeChatId, setActiveChatId] = useState(null);
  const [workspaceMode, setWorkspaceMode] = useState('chat');
  const [message, setMessage] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchMode, setSearchMode] = useState('none');
  const [isSending, setIsSending] = useState(false);
  const [theme, setTheme] = useState(loadTheme);
  const [isIncognito, setIsIncognito] = useState(false);
  const [editingChatId, setEditingChatId] = useState(null);
  const [chatTitleDraft, setChatTitleDraft] = useState('');
  const [actionError, setActionError] = useState('');
  const [copiedMessageId, setCopiedMessageId] = useState('');
  const [factCheckerEnabled, setFactCheckerEnabled] = useState(false);
  const [factChecks, setFactChecks] = useState({});
  const [documentFile, setDocumentFile] = useState(null);
  const textareaRef = useRef(null);
  const documentInputRef = useRef(null);
  const chatHydrationRequest = useRef(null);
  const isDark = theme === 'dark';
  const activeChat = chats.find((chat) => chat.id === activeChatId);
  const activeAssistantMode = activeChat?.assistantMode ?? workspaceMode;
  const activeDocument = [...(activeChat?.messages ?? [])]
    .reverse()
    .find((item) => item.role === 'user' && item.documentId);
  const savedChats = useMemo(
    () => chats.filter((chat) => chat.incognito !== true),
    [chats],
  );
  const lastAssistantMessageIndex = activeChat
    ? activeChat.messages.reduce(
        (lastIndex, item, index) => item.role === 'assistant' ? index : lastIndex,
        -1,
      )
    : -1;

  useEffect(() => {
    let cancelled = false;

    if (!chatHydrationRequest.current) {
      chatHydrationRequest.current = (async () => {
        let response = await getChats();
        if (response.localOnly) return { response, importedLocalIds: new Set() };

        const localChats = loadChats().filter((chat) => chat.localOnly);
        let importedLocalIds = new Set();
        if (localChats.length) {
          const importResponse = await importLocalChats(
            localChats.map((chat) => ({
              localId: chat.id,
              title: chat.title,
              messages: chat.messages,
              assistantMode: chat.assistantMode,
            })),
          );
          importedLocalIds = new Set(
            importResponse.imported.map(({ localId }) => localId),
          );
          response = await getChats();
        }

        return { response, importedLocalIds };
      })();
    }

    chatHydrationRequest.current
      .then(({ response, importedLocalIds }) => {
        if (cancelled || response.localOnly) return;
        setChats((previousChats) => {
          const serverChatIds = new Set(response.chats.map((chat) => chat.id));
          const unsyncedChats = previousChats.filter(
            (chat) =>
              chat.localOnly &&
              !importedLocalIds.has(chat.id) &&
              !serverChatIds.has(chat.id),
          );
          const chatsCreatedDuringHydration = previousChats.filter(
            (chat) =>
              !initialChatIds.current.has(chat.id) &&
              !importedLocalIds.has(chat.id) &&
              !serverChatIds.has(chat.id),
          );
          return [...response.chats, ...unsyncedChats, ...chatsCreatedDuringHydration]
            .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
        });
      })
      .catch((error) => {
        console.error('Unable to load chats from MongoDB.', error);
        if (!cancelled) {
          setActionError(
            error.response?.data?.message ||
              'Unable to load saved chats. Your local chat history is still available.',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(savedChats));
    } catch (error) {
      console.error('Unable to save chat history to local storage.', error);
    }
  }, [savedChats]);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.error('Unable to save theme preference.', error);
    }
  }, [theme]);

  function startNewChat(mode = workspaceMode) {
    setActiveChatId(null);
    setWorkspaceMode(mode);
    setMessage('');
    setDocumentFile(null);
    setSidebarOpen(false);
    textareaRef.current?.focus();
  }

  function switchWorkspaceMode(mode) {
    if (mode === workspaceMode || isSending) return;
    startNewChat(mode);
  }

  function toggleIncognito() {
    if (isSending) return;
    startNewChat();
    setIsIncognito((enabled) => !enabled);
  }

  function submitMessage(event) {
    event.preventDefault();
    void sendContent(message.trim());
  }

  async function checkAnswer(chatId, messageIndex, answer) {
    const key = `${chatId}:${messageIndex}`;
    setFactChecks((previous) => ({
      ...previous,
      [key]: { status: 'checking' },
    }));

    try {
      const report = await requestFactCheck(answer);
      setFactChecks((previous) => ({
        ...previous,
        [key]: { status: 'complete', report },
      }));
    } catch (error) {
      console.error('Unable to fact-check response.', error);
      setFactChecks((previous) => ({
        ...previous,
        [key]: {
          status: 'error',
          message:
            error.response?.data?.message ||
            'Unable to verify this response. Check the backend and search provider settings.',
        },
      }));
    }
  }

  async function sendContent(content) {
    if (!content || isSending) return;

    const requestedSearchMode = searchMode;
    const requestedAssistantMode = activeAssistantMode;
    const timestamp = new Date().toISOString();
    const existingChat = chats.find((chat) => chat.id === activeChatId);
    const checkAnswerAfterResponse =
      factCheckerEnabled && !isIncognito && existingChat?.incognito !== true;
    const newChatId = existingChat?.id ?? crypto.randomUUID();
    const attachedDocumentId = documentFile ? undefined : activeDocument?.documentId;
    const userMessage = {
      role: 'user',
      content,
      ...(documentFile
        ? { documentName: documentFile.name }
        : attachedDocumentId
          ? {
              documentId: attachedDocumentId,
              documentName: activeDocument.documentName,
            }
          : {}),
    };
    let serverChatId =
      existingChat &&
      !existingChat.localOnly &&
      /^[a-f\d]{24}$/i.test(existingChat.id)
        ? existingChat.id
        : undefined;

    if (existingChat) {
      setChats((previousChats) =>
        previousChats
          .map((chat) =>
            chat.id === existingChat.id
              ? {
                  ...chat,
                  messages: [...chat.messages, userMessage],
                  updatedAt: timestamp,
                }
              : chat,
          )
          .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt)),
      );
    } else {
      const newChat = {
        id: newChatId,
        title: content.length > 42 ? `${content.slice(0, 42).trim()}…` : content,
        messages: [userMessage],
        updatedAt: timestamp,
        incognito: isIncognito,
        localOnly: true,
        assistantMode: requestedAssistantMode,
      };

      setChats((previousChats) => [newChat, ...previousChats]);
      setActiveChatId(newChat.id);
    }

    setMessage('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setIsSending(true);

    try {
      if (existingChat?.localOnly && !existingChat.incognito && !isIncognito) {
        try {
          const importResponse = await importLocalChats([{
            localId: existingChat.id,
            title: existingChat.title,
            messages: existingChat.messages,
            assistantMode: existingChat.assistantMode,
          }]);
          serverChatId = importResponse.imported.find(
            ({ localId }) => localId === existingChat.id,
          )?.id;
          if (!serverChatId) {
            throw new Error('The local chat import did not return a saved chat.');
          }
        } catch (error) {
          if (error.response?.status !== 503) throw error;
        }
      }

      const response = await sendMessage({
        message: content,
        chatId: serverChatId,
        history: existingChat?.messages ?? [],
        searchMode: requestedSearchMode,
        assistantMode: requestedAssistantMode,
        incognito: existingChat?.incognito === true || isIncognito,
        document: documentFile,
        documentId: attachedDocumentId,
      });

      const assistantReply = response.message;
      const persistedChatId = response.chat?._id || newChatId;
      const userMessageIndex = existingChat?.messages.length ?? 0;

      setChats((previousChats) =>
        previousChats
          .map((chat) =>
            chat.id === newChatId
              ? {
                  ...chat,
                  id: persistedChatId,
                  title: response.chat?.title || chat.title,
                  localOnly: response.localOnly ?? !response.chat,
                  assistantMode: response.assistantMode ?? requestedAssistantMode,
                  messages: [
                    ...chat.messages.map((item, index) =>
                      index === userMessageIndex && response.document
                        ? {
                            ...item,
                            documentId: response.document.id,
                            documentName: response.document.name,
                          }
                        : item,
                    ),
                    {
                      role: 'assistant',
                      content: assistantReply,
                      sources: response.sources ?? [],
                      searchMode: response.searchMode ?? requestedSearchMode,
                      assistantMode: response.assistantMode ?? requestedAssistantMode,
                    },
                  ],
                  updatedAt: new Date().toISOString(),
                }
              : chat,
          )
          .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt)),
      );
      setActiveChatId((currentChatId) =>
        currentChatId === newChatId ? persistedChatId : currentChatId,
      );
      if (checkAnswerAfterResponse) {
        void checkAnswer(persistedChatId, userMessageIndex + 1, assistantReply);
      }
      if (response.document) setDocumentFile(null);
    } catch (error) {
      console.error('Unable to get AI response.', error);
      const errorMessage =
        error.response?.data?.message ||
        (error.request
          ? 'Cannot connect to the server. Check that the backend is running.'
          : 'Unable to get an AI response. Please try again.');
      setChats((previousChats) =>
        previousChats
          .map((chat) =>
            chat.id === newChatId
              ? {
                  ...chat,
                  messages: [
                    ...chat.messages,
                    { role: 'assistant', content: `Unable to get an AI response: ${errorMessage}` },
                  ],
                  updatedAt: new Date().toISOString(),
                }
              : chat,
          )
          .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt)),
      );
    } finally {
      setIsSending(false);
    }
  }

  async function removeChat(event, chatId) {
    event.stopPropagation();
    const chat = chats.find((item) => item.id === chatId);
    if (!chat) return;

    if (!chat.localOnly && /^[a-f\d]{24}$/i.test(chatId)) {
      try {
        await deleteChatRequest(chatId);
      } catch (error) {
        console.error('Unable to delete chat.', error);
        setActionError(error.response?.data?.message || 'Unable to delete this chat. Please try again.');
        return;
      }
    }

    setChats((previousChats) => previousChats.filter((chat) => chat.id !== chatId));
    if (activeChatId === chatId) setActiveChatId(null);
    if (editingChatId === chatId) setEditingChatId(null);
    setActionError('');
  }

  function beginRenameChat(event, chat) {
    event.stopPropagation();
    setActionError('');
    setEditingChatId(chat.id);
    setChatTitleDraft(chat.title);
  }

  async function saveChatTitle(event, chat) {
    event.preventDefault();
    const title = chatTitleDraft.trim();
    if (!title || title.length > 120) {
      setActionError('Chat titles must be between 1 and 120 characters.');
      return;
    }

    if (!chat.localOnly && /^[a-f\d]{24}$/i.test(chat.id)) {
      try {
        await renameChat(chat.id, title);
      } catch (error) {
        console.error('Unable to rename chat.', error);
        setActionError(error.response?.data?.message || 'Unable to rename this chat. Please try again.');
        return;
      }
    }

    setChats((previousChats) =>
      previousChats.map((item) => item.id === chat.id ? { ...item, title } : item),
    );
    setEditingChatId(null);
    setActionError('');
  }

  async function regenerateAnswer(chat, assistantIndex) {
    const userIndex = chat.messages
      .slice(0, assistantIndex)
      .reduce((lastIndex, item, index) => item.role === 'user' ? index : lastIndex, -1);
    if (userIndex === -1 || isSending) return;

    let serverChatId =
      !chat.localOnly && /^[a-f\d]{24}$/i.test(chat.id) ? chat.id : undefined;
    setIsSending(true);
    setActionError('');

    try {
      if (chat.localOnly && !chat.incognito) {
        try {
          const importResponse = await importLocalChats([{
            localId: chat.id,
            title: chat.title,
            messages: chat.messages,
            assistantMode: chat.assistantMode,
          }]);
          serverChatId = importResponse.imported.find(
            ({ localId }) => localId === chat.id,
          )?.id;
          if (!serverChatId) {
            throw new Error('The local chat import did not return a saved chat.');
          }
        } catch (error) {
          if (error.response?.status !== 503) throw error;
        }
      }

      const response = await sendMessage({
        message: chat.messages[userIndex].content,
        chatId: serverChatId,
        history: chat.messages.slice(0, userIndex),
        searchMode: chat.messages[assistantIndex].searchMode ?? 'none',
        assistantMode: chat.assistantMode ?? 'chat',
        incognito: chat.incognito === true,
        regenerate: Boolean(serverChatId),
        document:
          chat.messages[userIndex].documentId ||
          chat.messages[userIndex].documentName !== documentFile?.name
            ? undefined
            : documentFile,
        documentId: chat.messages[userIndex].documentId,
      });
      const replacementChatId =
        response.localOnly !== true && response.chat?._id
          ? response.chat._id
          : chat.id;

      setChats((previousChats) =>
        previousChats.map((item) =>
          item.id === chat.id
            ? {
                ...item,
                id: replacementChatId,
                localOnly: response.localOnly ?? item.localOnly,
                messages: item.messages.map((entry, index) =>
                  index === assistantIndex
                    ? {
                        ...entry,
                        content: response.message,
                        sources: response.sources ?? [],
                        searchMode: response.searchMode ?? 'none',
                        assistantMode: response.assistantMode ?? chat.assistantMode ?? 'chat',
                      }
                    : entry,
                ),
                updatedAt: new Date().toISOString(),
              }
            : item,
        ),
      );
      if (replacementChatId !== chat.id) {
        setActiveChatId((currentChatId) =>
          currentChatId === chat.id ? replacementChatId : currentChatId,
        );
      }
      if (factCheckerEnabled && !chat.incognito) {
        void checkAnswer(replacementChatId, assistantIndex, response.message);
      }
    } catch (error) {
      console.error('Unable to regenerate AI response.', error);
      setActionError(error.response?.data?.message || 'Unable to regenerate this response. Please try again.');
    } finally {
      setIsSending(false);
    }
  }

  async function copyResponse(content, messageId) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMessageId(messageId);
      setActionError('');
    } catch (error) {
      console.error('Unable to copy response.', error);
      setActionError('Unable to copy this response. Check your clipboard permissions and try again.');
    }
  }

  function handleDocumentChange(event) {
    const [file] = event.target.files ?? [];
    event.target.value = '';
    if (!file) return;

    if (!DOCUMENT_EXTENSIONS.test(file.name)) {
      setActionError('Choose a PDF, DOCX, or TXT document.');
      return;
    }
    if (file.size > MAX_DOCUMENT_SIZE) {
      setActionError('Documents must be 10 MB or smaller.');
      return;
    }

    setDocumentFile(file);
    setActionError('');
  }

  function runDocumentAction(prompt) {
    if (isSending || (!documentFile && !activeDocument?.documentId)) return;
    void sendContent(prompt);
  }

  function handleComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form.requestSubmit();
    }
  }

  return (
    <main className={`flex h-dvh overflow-hidden ${isDark ? 'bg-[#212121] text-[#ececec]' : 'bg-white text-slate-900'}`}>
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close chat history"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-20 bg-black/50"
        />
      )}

      <aside
        id="chat-history-sidebar"
        aria-label="Chat history and settings"
        className={`fixed inset-y-0 left-0 z-30 flex w-{260px} shrink-0 flex-col p-3 transition-transform duration-200 ${
          isDark ? 'bg-[#171717]' : 'bg-slate-100'
        } ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-5 flex items-center justify-between px-2 py-2">
          <a href="/dashboard" className="text-lg font-semibold tracking-tight">
            syntra<span className="text-violet-400">.</span>
          </a>
          <button
            type="button"
            aria-label="Close sidebar"
            onClick={() => setSidebarOpen(false)}
            className={`rounded-lg p-2 transition ${
              isDark
                ? 'text-[#a3a3a3] hover:bg-[#262626] hover:text-white'
                : 'text-slate-500 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5">
              <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <button
          type="button"
          onClick={() => startNewChat()}
          className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition ${
            isDark
              ? 'border-white/10 hover:bg-[#262626]'
              : 'border-slate-300 hover:bg-slate-200'
          }`}
        >
          <NewChatIcon />
          <span>New chat</span>
        </button>

        <button
          type="button"
          onClick={() => switchWorkspaceMode('chat')}
          aria-pressed={workspaceMode === 'chat' && !activeChatId}
          className={`mt-2 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition ${
            workspaceMode === 'chat' && !activeChatId
              ? isDark
                ? 'border-white/15 bg-[#262626] text-white'
                : 'border-slate-400 bg-slate-200 text-slate-900'
              : isDark
                ? 'border-white/10 text-[#c5c5c5] hover:bg-[#262626]'
                : 'border-slate-300 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <span aria-hidden="true" className="font-mono text-xs font-semibold">S</span>
          <span>Smart AI Chat</span>
        </button>
        <button
          type="button"
          onClick={() => switchWorkspaceMode('coding')}
          aria-pressed={workspaceMode === 'coding' && !activeChatId}
          className={`mt-2 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition ${
            workspaceMode === 'coding' && !activeChatId
              ? 'border-violet-400/40 bg-violet-400/10 text-violet-300'
              : isDark
                ? 'border-white/10 text-[#c5c5c5] hover:bg-[#262626]'
                : 'border-slate-300 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <span aria-hidden="true" className="font-mono text-xs font-semibold">{'</>'}</span>
          <span>AI Coding Assistant</span>
        </button>
        <button
          type="button"
          onClick={() => switchWorkspaceMode('study')}
          aria-pressed={workspaceMode === 'study' && !activeChatId}
          className={`mt-2 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition ${
            workspaceMode === 'study' && !activeChatId
              ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
              : isDark
                ? 'border-white/10 text-[#c5c5c5] hover:bg-[#262626]'
                : 'border-slate-300 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4 shrink-0">
            <path
              d="M4 5.5c2.8-.9 5.5-.5 8 1.2v13c-2.5-1.7-5.2-2.1-8-1.2v-13Zm16 0c-2.8-.9-5.5-.5-8 1.2v13c2.5-1.7 5.2-2.1 8-1.2v-13Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <span>Study Assistant</span>
        </button>

        <button
          type="button"
          onClick={() => setFactCheckerEnabled((enabled) => !enabled)}
          aria-pressed={factCheckerEnabled}
          className={`mt-2 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition ${
            factCheckerEnabled
              ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
              : isDark
                ? 'border-white/10 text-[#c5c5c5] hover:bg-[#262626]'
                : 'border-slate-300 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <span aria-hidden="true" className="font-mono text-sm font-semibold">✓</span>
          <span className="min-w-0 flex-1">Trust Score / Fact Checker</span>
          <span className="text-[10px] uppercase tracking-wide">
            {factCheckerEnabled ? 'On' : 'Off'}
          </span>
        </button>
        <p className={`px-3 pt-1 text-[11px] leading-4 ${isDark ? 'text-[#777]' : 'text-slate-500'}`}>
          Checks new responses against web sources.
        </p>

        <button
          type="button"
          onClick={() =>
            setSearchMode((mode) => (mode === 'internet' ? 'none' : 'internet'))
          }
          aria-pressed={searchMode === 'internet'}
          disabled={isSending}
          className={`mt-2 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
            searchMode === 'internet'
              ? 'border-sky-400/40 bg-sky-400/10 text-sky-300'
              : isDark
                ? 'border-white/10 text-[#c5c5c5] hover:bg-[#262626]'
                : 'border-slate-300 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4 shrink-0">
            <circle cx="10.8" cy="10.8" r="6.3" stroke="currentColor" strokeWidth="1.7" />
            <path d="m15.5 15.5 4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
          <span className="min-w-0 flex-1">Internet Search</span>
          <span className="text-[10px] uppercase tracking-wide">
            {searchMode === 'internet' ? 'On' : 'Off'}
          </span>
        </button>
        <p className={`px-3 pt-1 text-[11px] leading-4 ${isDark ? 'text-[#777]' : 'text-slate-500'}`}>
          Search the web for current information.
        </p>

        <button
          type="button"
          onClick={() =>
            setSearchMode((mode) => (mode === 'deep' ? 'none' : 'deep'))
          }
          aria-pressed={searchMode === 'deep'}
          disabled={isSending}
          className={`mt-2 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
            searchMode === 'deep'
              ? 'border-violet-400/40 bg-violet-400/10 text-violet-300'
              : isDark
                ? 'border-white/10 text-[#c5c5c5] hover:bg-[#262626]'
                : 'border-slate-300 text-slate-600 hover:bg-slate-200'
          }`}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4 shrink-0">
            <path
              d="M12 3v3m0 12v3M3 12h3m12 0h3M5.64 5.64l2.12 2.12m8.48 8.48 2.12 2.12m0-12.72-2.12 2.12m-8.48 8.48-2.12 2.12"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6" />
          </svg>
          <span className="min-w-0 flex-1">Deep Search</span>
          <span className="text-[10px] uppercase tracking-wide">
            {searchMode === 'deep' ? 'On' : 'Off'}
          </span>
        </button>
        <p className={`px-3 pt-1 text-[11px] leading-4 ${isDark ? 'text-[#777]' : 'text-slate-500'}`}>
          Researches multiple sources for a more detailed answer.
        </p>

        <div className="mt-8 min-h-0 flex-1 overflow-y-auto">
          <p className={`mb-2 px-3 text-xs font-medium ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>Recent</p>
          {savedChats.length === 0 ? (
            <p className={`px-3 py-2 text-xs leading-5 ${isDark ? 'text-[#777]' : 'text-slate-500'}`}>
              Your conversations will show up here.
            </p>
          ) : (
            <ul className="space-y-1">
              {savedChats.map((chat) => (
                <li key={chat.id}>
                  {editingChatId === chat.id ? (
                    <form
                      onSubmit={(event) => saveChatTitle(event, chat)}
                      className={`flex gap-1 rounded-lg p-1 ${
                        isDark ? 'bg-[#2f2f2f]' : 'bg-slate-200'
                      }`}
                    >
                      <input
                        autoFocus
                        value={chatTitleDraft}
                        maxLength={120}
                        aria-label="Chat title"
                        onChange={(event) => setChatTitleDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setEditingChatId(null);
                        }}
                        className={`min-w-0 flex-1 bg-transparent px-2 text-sm outline-none ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      />
                      <button
                        type="submit"
                        aria-label="Save chat title"
                        className="rounded px-2 text-xs font-medium text-violet-400 hover:bg-white/10"
                      >
                        Save
                      </button>
                    </form>
                  ) : (
                    <div
                      className={`group flex items-center gap-1 rounded-lg pr-1 transition ${
                        activeChatId === chat.id
                          ? isDark
                            ? 'bg-[#2f2f2f] text-white'
                            : 'bg-slate-200 text-slate-900'
                          : isDark
                            ? 'text-[#c5c5c5] hover:bg-[#242424]'
                            : 'text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveChatId(chat.id);
                          setWorkspaceMode(chat.assistantMode ?? 'chat');
                          setDocumentFile(null);
                          setSidebarOpen(false);
                        }}
                        className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm"
                      >
                        {chat.title}
                      </button>
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={(event) => beginRenameChat(event, chat)}
                        aria-label={`Rename ${chat.title}`}
                        className={`rounded p-1 opacity-0 transition group-hover:opacity-100 focus:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 ${
                          isDark
                            ? 'text-[#8e8e8e] hover:bg-[#3b3b3b] hover:text-white'
                            : 'text-slate-500 hover:bg-slate-300 hover:text-slate-900'
                        }`}
                      >
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4">
                          <path
                            d="m15 5 4 4M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={(event) => removeChat(event, chat.id)}
                        aria-label={`Delete ${chat.title}`}
                        className={`rounded p-1 opacity-0 transition group-hover:opacity-100 focus:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 ${
                          isDark
                            ? 'text-[#8e8e8e] hover:bg-[#3b3b3b] hover:text-white'
                            : 'text-slate-500 hover:bg-slate-300 hover:text-slate-900'
                        }`}
                      >
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4">
                          <path
                            d="M4 7h16m-10 4v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={`mt-3 border-t px-3 pt-4 text-xs ${isDark ? 'border-white/10 text-[#8e8e8e]' : 'border-slate-300 text-slate-500'}`}>
          {isIncognito ? 'Incognito chats are not saved' : 'Chats are saved on this device'}
        </div>
      </aside>

      <section className={`flex min-w-0 flex-1 flex-col ${isDark ? 'bg-[#212121] text-[#ececec]' : 'bg-white text-slate-900'}`}>
        <header className="flex h-14 shrink-0 items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Open chat history"
              aria-controls="chat-history-sidebar"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
              className={`rounded-lg p-2 transition ${
                isDark
                  ? 'text-[#c5c5c5] hover:bg-white/10'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5">
                <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
            <span className={`text-sm font-medium ${isDark ? 'text-[#ececec]' : 'text-slate-800'}`}>
              {activeAssistantMode === 'coding'
                ? 'AI Coding Assistant'
                : activeAssistantMode === 'study'
                  ? 'Study Assistant'
                  : 'Syntra'}
            </span>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={`size-4 ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
              <path d="m6 8 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((currentTheme) => currentTheme === 'dark' ? 'light' : 'dark')}
              aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                isDark
                  ? 'border-white/10 text-[#c5c5c5] hover:bg-white/10'
                  : 'border-slate-300 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {isDark ? 'Light mode' : 'Dark mode'}
            </button>
            <div className={`flex size-8 items-center justify-center rounded-full bg-violet-500/20 text-xs font-semibold ${isDark ? 'text-violet-200' : 'text-violet-700'}`}>
              S
            </div>
          </div>
        </header>

        <div className={`flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 md:px-6 ${
          isDark ? 'border-white/10' : 'border-slate-200'
        }`}>
          <button
            type="button"
            onClick={toggleIncognito}
            disabled={isSending}
            aria-pressed={isIncognito}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
              isIncognito
                ? 'border-violet-400/50 bg-violet-400/15 text-violet-300'
                : isDark
                  ? 'border-white/10 text-[#c5c5c5] hover:bg-white/10'
                  : 'border-slate-300 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {isIncognito ? 'Incognito on' : 'Incognito'}
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-4">
            {actionError && (
              <p role="alert" className="mx-auto mt-3 w-fit rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">
                {actionError}
              </p>
            )}
            {isIncognito && (
              <p className="mx-auto mt-3 w-fit rounded-full border border-violet-400/30 bg-violet-400/10 px-3 py-1 text-xs text-violet-300">
                Incognito chat — this conversation won’t be saved
              </p>
            )}
            {activeChat?.messages.length ? (
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 py-10 md:py-14">
                {activeChat.messages.map((chatMessage, index) => {
                  const factCheck = factChecks[`${activeChat.id}:${index}`];
                  return (
                  <article key={`${activeChat.id}-${index}`} className="flex gap-4">
                    <div className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      isDark ? 'bg-[#343434] text-white' : 'bg-slate-200 text-slate-700'
                    }`}>
                      {chatMessage.role === 'user' ? 'You' : 'S'}
                    </div>
                    <div className="min-w-0 flex-1">
                      {chatMessage.role === 'assistant' ? (
                        <MarkdownContent content={chatMessage.content} isDark={isDark} />
                      ) : (
                        <p className={`whitespace-pre-wrap pt-1.5 text-[15px] leading-7 ${isDark ? 'text-[#ececec]' : 'text-slate-800'}`}>
                          {chatMessage.content}
                        </p>
                      )}
                      {chatMessage.documentName && (
                        <p className={`mt-2 text-xs ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
                          Attached: {chatMessage.documentName}
                        </p>
                      )}
                      {chatMessage.sources?.length > 0 && (
                        <div className="mt-4">
                          <p className={`mb-2 text-xs font-medium ${isDark ? 'text-[#a3a3a3]' : 'text-slate-500'}`}>
                            Sources
                          </p>
                          <ul className="flex flex-wrap gap-2">
                            {chatMessage.sources.map((source, sourceIndex) => (
                              <li key={`${source.url}-${sourceIndex}`}>
                                <a
                                  href={source.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition ${
                                    isDark
                                      ? 'border-white/10 text-[#c5c5c5] hover:border-white/25 hover:text-white'
                                      : 'border-slate-300 text-slate-600 hover:border-slate-400 hover:text-slate-900'
                                  }`}
                                >
                                  <span className="text-violet-300">[{sourceIndex + 1}]</span>
                                  <span className="max-w-56 truncate">{source.title}</span>
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {chatMessage.role === 'assistant' && factCheck && (
                        <section
                          aria-label="Trust score fact check"
                          className={`mt-4 rounded-2xl border p-4 ${
                            isDark
                              ? 'border-white/10 bg-[#181818]'
                              : 'border-slate-200 bg-slate-50'
                          }`}
                        >
                          {factCheck.status === 'checking' && (
                            <p role="status" className="text-sm text-amber-300">
                              Checking claims against web sources…
                            </p>
                          )}
                          {factCheck.status === 'error' && (
                            <p role="alert" className="text-sm text-red-400">
                              Fact check failed: {factCheck.message}
                            </p>
                          )}
                          {factCheck.status === 'complete' && (
                            <>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                <p className="text-sm font-semibold text-amber-300">
                                  Trust score: {factCheck.report.trustScore === null
                                    ? 'Not rated'
                                    : `${factCheck.report.trustScore}%`}
                                </p>
                                <p className={`text-xs ${isDark ? 'text-[#a3a3a3]' : 'text-slate-500'}`}>
                                  Confidence: {factCheck.report.confidenceScore === null
                                    ? 'N/A'
                                    : `${factCheck.report.confidenceScore}%`}
                                </p>
                              </div>
                              <p className={`mt-1 text-[11px] leading-5 ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
                                Trust score is the share of claims supported by the search results; it is not a guarantee.
                              </p>
                              {factCheck.report.claims.length === 0 ? (
                                <p className={`mt-3 text-sm ${isDark ? 'text-[#c5c5c5]' : 'text-slate-600'}`}>
                                  No verifiable factual claims were found.
                                </p>
                              ) : (
                                <ul className="mt-3 space-y-3">
                                  {factCheck.report.claims.map((claim, claimIndex) => {
                                    const statusTone = claim.status === 'Verified'
                                      ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                                      : claim.status === 'Disputed'
                                        ? 'border-red-400/30 bg-red-400/10 text-red-300'
                                        : 'border-amber-400/30 bg-amber-400/10 text-amber-300';
                                    const citedSources = claim.sourceNumbers
                                      .map((sourceNumber) =>
                                        factCheck.report.sources.find(
                                          (source) => source.number === sourceNumber,
                                        ),
                                      )
                                      .filter(Boolean);

                                    return (
                                      <li
                                        key={`${claim.claim}-${claimIndex}`}
                                        className={`rounded-xl border p-3 ${
                                          isDark ? 'border-white/10' : 'border-slate-200'
                                        }`}
                                      >
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${statusTone}`}>
                                            {claim.status}
                                          </span>
                                          <span className={`text-[11px] ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
                                            Confidence {claim.confidence}%
                                          </span>
                                        </div>
                                        <p className={`mt-2 text-sm leading-5 ${isDark ? 'text-[#ececec]' : 'text-slate-800'}`}>
                                          {claim.claim}
                                        </p>
                                        {claim.explanation && (
                                          <p className={`mt-1 text-xs leading-5 ${isDark ? 'text-[#a3a3a3]' : 'text-slate-600'}`}>
                                            {claim.explanation}
                                          </p>
                                        )}
                                        {citedSources.length > 0 ? (
                                          <div className="mt-2 flex flex-wrap gap-2">
                                            {citedSources.map((source) => (
                                              <a
                                                key={source.number}
                                                href={source.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex max-w-full items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-xs text-amber-200 underline decoration-amber-400/50 underline-offset-2"
                                              >
                                                <span>[{source.number}]</span>
                                                <mark className="truncate bg-amber-300/20 text-amber-100">
                                                  {source.title}
                                                </mark>
                                              </a>
                                            ))}
                                          </div>
                                        ) : (
                                          <p className={`mt-2 text-[11px] ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
                                            No source directly supports this claim.
                                          </p>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                              {factCheck.report.sources.length > 0 && (
                                <details className="mt-3">
                                  <summary className={`cursor-pointer text-xs font-medium ${isDark ? 'text-[#c5c5c5]' : 'text-slate-600'}`}>
                                    Review all {factCheck.report.sources.length} sources
                                  </summary>
                                  <ul className="mt-2 space-y-2">
                                    {factCheck.report.sources.map((source) => {
                                      const cited = factCheck.report.claims.some((claim) =>
                                        claim.sourceNumbers.includes(source.number),
                                      );
                                      return (
                                        <li key={source.number}>
                                          <a
                                            href={source.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className={`block rounded-lg border p-2 text-xs ${
                                              cited
                                                ? 'border-amber-400/40 bg-amber-400/10'
                                                : isDark
                                                  ? 'border-white/10'
                                                  : 'border-slate-200'
                                            }`}
                                          >
                                            <span className={cited ? 'text-amber-200' : isDark ? 'text-[#c5c5c5]' : 'text-slate-700'}>
                                              [{source.number}] {source.title}
                                            </span>
                                            {source.excerpt && (
                                              <span className={`mt-1 block leading-5 ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
                                                {cited ? (
                                                  <mark className="bg-amber-300/20 text-amber-100">
                                                    {source.excerpt}
                                                  </mark>
                                                ) : source.excerpt}
                                              </span>
                                            )}
                                          </a>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </details>
                              )}
                            </>
                          )}
                        </section>
                      )}
                      {chatMessage.role === 'assistant' && (
                        <div className="mt-2 flex items-center gap-3">
                          <button
                            type="button"
                            disabled={factCheck?.status === 'checking'}
                            onClick={() => void checkAnswer(activeChat.id, index, chatMessage.content)}
                            className={`text-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
                              isDark ? 'text-amber-300 hover:text-amber-200' : 'text-amber-700 hover:text-amber-800'
                            }`}
                          >
                            {factCheck?.status === 'checking' ? 'Checking…' : 'Fact check'}
                          </button>
                          {index === lastAssistantMessageIndex && (
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={() => regenerateAnswer(activeChat, index)}
                              className={`text-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                isDark ? 'text-[#8e8e8e] hover:text-white' : 'text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              Regenerate
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => copyResponse(chatMessage.content, `${activeChat.id}-${index}`)}
                            className={`text-xs transition ${
                              isDark ? 'text-[#8e8e8e] hover:text-white' : 'text-slate-500 hover:text-slate-900'
                            }`}
                          >
                            {copiedMessageId === `${activeChat.id}-${index}` ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                  );
                })}
              </div>
            ) : (
              <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center pb-10">
                <div className="mb-8 text-center">
                  <div className="mx-auto mb-5 flex size-12 items-center justify-center rounded-2xl bg-violet-500/15 text-xl font-semibold text-violet-300">
                    {activeAssistantMode === 'coding'
                      ? '</>'
                      : activeAssistantMode === 'study'
                        ? 'L'
                        : 'S'}
                  </div>
                  <h1 className={`text-2xl font-semibold tracking-tight sm:text-3xl ${isDark ? 'text-[#f4f4f4]' : 'text-slate-900'}`}>
                    {activeAssistantMode === 'coding'
                      ? 'Your AI Coding Assistant'
                      : activeAssistantMode === 'study'
                        ? 'Study a topic'
                        : 'What can I help with?'}
                  </h1>
                  {activeAssistantMode === 'coding' && (
                    <p className={`mt-2 text-sm ${isDark ? 'text-[#a3a3a3]' : 'text-slate-500'}`}>
                      Explain code, translate it between languages, or plan a project structure.
                    </p>
                  )}
                  {activeAssistantMode === 'study' && (
                    <p className={`mt-2 text-sm ${isDark ? 'text-[#a3a3a3]' : 'text-slate-500'}`}>
                      Enter a topic for a structured guide with examples and exam questions.
                    </p>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(activeAssistantMode === 'coding'
                    ? codingSuggestions
                    : activeAssistantMode === 'study'
                      ? studySuggestions
                      : suggestions
                  ).map((suggestion) => (
                    <button
                      key={suggestion.title}
                      type="button"
                      onClick={() => {
                        setMessage(suggestion.prompt);
                        textareaRef.current?.focus();
                      }}
                      className={`rounded-2xl border p-4 text-left transition ${
                        isDark
                          ? 'border-white/10 hover:border-white/20 hover:bg-white/5'
                          : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`block text-sm font-medium ${isDark ? 'text-[#e5e5e5]' : 'text-slate-700'}`}>
                        {suggestion.title}
                      </span>
                      <span className={`mt-1 block text-xs ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
                        {suggestion.description ?? suggestion.prompt.trim()}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 px-4 pb-4 pt-2">
            <form
              onSubmit={submitMessage}
              className={`mx-auto w-full max-w-3xl rounded-[1.75rem] border p-2 shadow-lg focus-within:border-violet-400/50 ${
                isDark
                  ? 'border-white/10 bg-[#2f2f2f] shadow-black/10'
                  : 'border-slate-300 bg-slate-100 shadow-slate-200/50'
              }`}
            >
              <input
                ref={documentInputRef}
                type="file"
                accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                onChange={handleDocumentChange}
                className="hidden"
              />
              {activeDocument && !documentFile && (
                <div className={`mb-2 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 ${
                  isDark ? 'bg-white/5' : 'bg-white'
                }`}>
                  <span className="min-w-0 flex-1 truncate text-xs">
                    Using saved document: {activeDocument.documentName}
                  </span>
                  {documentActions.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      disabled={isSending}
                      onClick={() => runDocumentAction(action.prompt)}
                      aria-label={`${action.label} saved document`}
                      className="rounded-full border border-violet-400/30 px-3 py-1 text-xs text-violet-300 transition hover:bg-violet-400/10 disabled:opacity-50"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
              {documentFile && (
                <div className={`mb-2 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 ${
                  isDark ? 'bg-white/5' : 'bg-white'
                }`}>
                  <span className="min-w-0 flex-1 truncate text-xs">{documentFile.name}</span>
                  {documentActions.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      disabled={isSending}
                      onClick={() => runDocumentAction(action.prompt)}
                      aria-label={`${action.label} attached document`}
                      className="rounded-full border border-violet-400/30 px-3 py-1 text-xs text-violet-300 transition hover:bg-violet-400/10 disabled:opacity-50"
                    >
                      {action.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={isSending}
                    aria-label="Remove attached document"
                    onClick={() => setDocumentFile(null)}
                    className={`rounded-full px-2 py-1 text-xs transition disabled:opacity-50 ${
                      isDark ? 'text-[#a3a3a3] hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    Remove
                  </button>
                </div>
              )}
              {(documentFile || activeDocument) && (
                <p className={`mb-2 px-3 text-[11px] ${isDark ? 'text-[#8e8e8e]' : 'text-slate-500'}`}>
                  Choose Summarize or Extract key info to run it directly; no message is needed.
                </p>
              )}
              <textarea
                ref={textareaRef}
                value={message}
                disabled={isSending}
                onChange={(event) => {
                  setMessage(event.target.value);
                  event.target.style.height = 'auto';
                  event.target.style.height = `${Math.min(event.target.scrollHeight, 180)}px`;
                }}
                onKeyDown={handleComposerKeyDown}
                rows={1}
                placeholder={
                  activeAssistantMode === 'coding'
                    ? 'Ask about code or describe a project'
                    : activeAssistantMode === 'study'
                      ? 'Enter a topic to study'
                      : 'Message Syntra'
                }
                aria-label={
                  activeAssistantMode === 'coding'
                    ? 'Message the AI Coding Assistant'
                    : activeAssistantMode === 'study'
                      ? 'Enter a topic to study'
                      : 'Message Syntra'
                }
                className={`block max-h-{180px} min-h-11 w-full resize-none bg-transparent px-3 py-3 text-sm leading-5 outline-none ${
                  isDark
                    ? 'text-white placeholder:text-[#8e8e8e]'
                    : 'text-slate-900 placeholder:text-slate-500'
                }`}
              />
              <div className="flex items-center justify-between px-1 pb-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => documentInputRef.current?.click()}
                    className={`rounded-full border px-3 py-1.5 text-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isDark
                        ? 'border-white/10 text-[#a3a3a3] hover:border-white/25 hover:text-white'
                        : 'border-slate-300 text-slate-600 hover:border-slate-400 hover:text-slate-900'
                    }`}
                  >
                    Attach document
                  </button>
                  <span className={`hidden px-1 text-xs sm:inline ${isDark ? 'text-[#777]' : 'text-slate-500'}`}>
                    Shift + Enter for a new line
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={!message.trim() || isSending}
                  aria-label="Send message"
                  className={`flex size-9 items-center justify-center rounded-full transition disabled:cursor-not-allowed ${
                    isDark
                      ? 'bg-white text-[#202020] hover:bg-[#dedede] disabled:bg-[#555] disabled:text-[#999]'
                      : 'bg-slate-800 text-white hover:bg-slate-700 disabled:bg-slate-300 disabled:text-slate-500'
                  }`}
                >
                  <SendIcon />
                </button>
              </div>
            </form>
            {isSending && (
              <p role="status" className={`mx-auto mt-2 max-w-3xl text-center text-xs ${isDark ? 'text-[#a3a3a3]' : 'text-slate-500'}`}>
                {searchMode === 'deep'
                  ? 'Researching multiple sources and preparing a cited report...'
                  : searchMode === 'internet'
                    ? 'Searching the internet...'
                    : 'Syntra is thinking...'}
              </p>
            )}
            <p className={`mx-auto mt-3 max-w-3xl text-center text-[11px] ${isDark ? 'text-[#777]' : 'text-slate-500'}`}>
              Syntra can make mistakes. Check important information.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
