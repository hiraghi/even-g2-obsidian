import { App, Editor, MarkdownView, Plugin, PluginSettingTab, Setting } from 'obsidian';
import { EditorView } from '@codemirror/view';
import { MirrorHub } from './hub';
import { buildMirrorPayload, composingReducer } from './payload';
import { throttleDelay } from './throttle';

interface MirrorPluginSettings {
  serverUrl: string;      // Relay server URL. Empty string disables relay.
  enabled: boolean;
  listenPort: number;     // Direct connection port. 0 disables direct hub.
}

const DEFAULT_SETTINGS: MirrorPluginSettings = {
  serverUrl: '',
  enabled: false,
  listenPort: 8789,
};

const SEND_THROTTLE_MS = 60;
const RECONNECT_MS = 5000;

export default class EvenG2MirrorPlugin extends Plugin {
  settings: MirrorPluginSettings = DEFAULT_SETTINGS;
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private sendTimer: number | null = null;
  private composing: string | null = null;
  private unloaded = false;
  private connectionId = 0;
  private pendingEditor: Editor | null = null;
  private hub: MirrorHub | null = null;
  private lastSendAt = 0;

  async onload(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    this.addSettingTab(new EvenG2MirrorSettingTab(this.app, this));

    this.registerEvent(
      this.app.workspace.on('editor-change', editor => {
        this.scheduleSend(editor);
      }),
    );
    this.registerEditorExtension(
      EditorView.updateListener.of(update => {
        if (update.selectionSet) this.scheduleSend();
      }),
    );

    this.registerDomEvent(document, 'compositionstart', event => {
      this.composing = composingReducer(this.composing, toCompositionInput(event));
      this.scheduleSend();
    }, true);
    this.registerDomEvent(document, 'compositionupdate', event => {
      this.composing = composingReducer(this.composing, toCompositionInput(event));
      this.scheduleSend();
    }, true);
    this.registerDomEvent(document, 'compositionend', event => {
      this.composing = composingReducer(this.composing, toCompositionInput(event));
      this.scheduleSend();
    }, true);

    if (this.settings.enabled) this.start();
  }

  onunload(): void {
    this.unloaded = true;
    this.disconnect();
    this.stopHub();
    if (this.sendTimer !== null) {
      window.clearTimeout(this.sendTimer);
      this.sendTimer = null;
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    if (this.settings.enabled) this.start();
    else {
      this.disconnect();
      this.stopHub();
    }
  }

  private start(): void {
    if (this.settings.serverUrl.trim()) this.connect();
    this.startHub();
  }

  private startHub(): void {
    this.stopHub();
    if (this.settings.listenPort > 0) {
      try { this.hub = new MirrorHub(this.settings.listenPort); } catch { this.hub = null; }
    }
  }

  private stopHub(): void {
    void this.hub?.close();
    this.hub = null;
  }

  private connect(): void {
    if (!this.settings.serverUrl.trim()) return;
    this.disconnect();
    const url = buildInputUrl(this.settings.serverUrl);
    const connectionId = ++this.connectionId;

    const open = () => {
      if (this.unloaded || !this.settings.enabled || connectionId !== this.connectionId) return;
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        this.scheduleReconnect(connectionId, open);
        return;
      }

      this.socket = socket;
      socket.addEventListener('open', () => {
        this.sendNow(this.pendingEditor ?? this.activeEditor());
      });
      socket.addEventListener('close', () => {
        if (this.socket === socket) this.socket = null;
        this.scheduleReconnect(connectionId, open);
      });
      socket.addEventListener('error', () => {
        socket.close();
      });
    };

    open();
  }

  private disconnect(): void {
    this.connectionId += 1;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      socket.close();
    }
  }

  private scheduleReconnect(connectionId: number, open: () => void): void {
    if (this.unloaded || !this.settings.enabled || connectionId !== this.connectionId || this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      open();
    }, RECONNECT_MS);
  }

  private scheduleSend(editor: Editor | null = null): void {
    if (!this.settings.enabled) return;
    if (editor) this.pendingEditor = editor;
    if (this.sendTimer !== null) return;
    const delay = throttleDelay(this.lastSendAt, Date.now(), SEND_THROTTLE_MS);
    this.sendTimer = window.setTimeout(() => {
      this.sendTimer = null;
      this.lastSendAt = Date.now();
      this.sendNow(this.pendingEditor ?? this.activeEditor());
      this.pendingEditor = null;
    }, delay);
  }

  private sendNow(editor: Editor | null): void {
    if (!this.settings.enabled || !editor) return;
    const text = editor.getValue();
    const cursorOffset = editor.posToOffset(editor.getCursor());
    const payload = JSON.stringify(buildMirrorPayload(
      this.app.workspace.getActiveFile()?.path ?? '',
      text,
      cursorOffset,
      this.composing,
    ));
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(payload);
    this.hub?.publish(payload);
  }

  private activeEditor(): Editor | null {
    return this.app.workspace.getActiveViewOfType(MarkdownView)?.editor ?? null;
  }
}

class EvenG2MirrorSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: EvenG2MirrorPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName('Enabled')
      .setDesc('Send active editor updates to the Even G2 mirror relay.')
      .addToggle(toggle => {
        toggle
          .setValue(this.plugin.settings.enabled)
          .onChange(async value => {
            this.plugin.settings.enabled = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName('Server URL')
      .setDesc('Relay server WebSocket URL (the obsidian-editor server). Leave empty to disable relay.')
      .addText(text => {
        text
          .setPlaceholder('ws://your-server-host:8788')
          .setValue(this.plugin.settings.serverUrl)
          .onChange(async value => {
            this.plugin.settings.serverUrl = value.trim();
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName('Direct listen port')
      .setDesc('WebSocket server port for direct G2 connection (0 = disabled).')
      .addText(text => {
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.listenPort))
          .setValue(String(this.plugin.settings.listenPort))
          .onChange(async value => {
            const parsed = Number.parseInt(value.trim(), 10);
            this.plugin.settings.listenPort = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
            await this.plugin.saveSettings();
          });
      });
  }
}

function buildInputUrl(serverUrl: string): string {
  const url = new URL(serverUrl);
  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = `${basePath}/ws/obsidian-input`.replace(/\/+/g, '/');
  url.hash = '';
  return url.toString();
}

function toCompositionInput(event: CompositionEvent) {
  return {
    type: event.type as 'compositionstart' | 'compositionupdate' | 'compositionend',
    data: event.data,
  };
}
