import {
  ActivityType, Client, DefaultWebSocketManagerOptions, Events, GatewayIntentBits, MessageFlags, Options, Partials, Routes,
  type Interaction,
} from "discord.js";
import { db, shockCounters, shockDrafts, shockTickets } from "@workspace/db";
import { and, eq, lt } from "drizzle-orm";
import { createWatcher, idleStatus } from "./watching";
import { enforceName, sweepNames } from "./name-guard";
import { config } from "./config";
import { commands } from "./commands";
import { botError } from "./store";
import { closeTicket, grantTicketAccess, idleReminders, recordActivity, recoverTickets, ticketButton } from "./tickets";
import { memberJoined, memberLeft } from "./welcome";
import { prefixCommand, sayModal, slashCommand } from "./actions";
import { startWizard, wizardStep } from "./wizard";
import { isOwner, isStaff, noMentions } from "./ui";
import { checkExistingConversations } from "./ticket-conversations";
import { logger } from "../lib/logger";
import { handleAiMessage } from "./ai";

export const botStatus = { state: "starting", message: "Starting Shock Market bot." };
let client: Client | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
const busy = new Set<string>();

async function interaction(i: Interaction) {
  if (!i.isRepliable()) return;
  if (i.guildId !== config.guildId) {
    await i.reply({ content: "This bot is configured for Shock Market.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (busy.has(i.user.id)) {
    await i.reply({ content: "Your previous action is still being processed. Please wait a moment.", flags: MessageFlags.Ephemeral });
    return;
  }
  busy.add(i.user.id);
  try {
    if (i.isChatInputCommand()) await slashCommand(i);
    else if (i.isStringSelectMenu() && i.customId === "sm:category") await startWizard(i);
    else if ((i.isStringSelectMenu() || i.isButton() || i.isModalSubmit()) && i.customId.startsWith("sm:w:")) await wizardStep(i);
    else if (i.isButton() && /^sm:(claim|close):/.test(i.customId)) await ticketButton(i);
    else if (i.isModalSubmit() && i.customId.startsWith("sm:closeform:")) await closeTicket(i);
    else if (i.isModalSubmit() && i.customId === "sm:say") await sayModal(i);
    else await i.reply({ content: "This action is no longer available. Please use the current panel.", flags: MessageFlags.Ephemeral });
  } catch (error) {
    botError("interaction", error);
    const code = (error as { code?: number }).code;
    const content = code === 50013 ? "The bot is missing a required Discord permission. Ask an owner to check its role and channel permissions." :
      code === 50001 ? "The bot cannot access that Discord channel. Ask an owner to check its permissions." :
      code === 50035 ? "Discord rejected one of the form values. Check the image, custom emojis, and text length." :
      code ? "Discord couldn't complete that action. Your ticket messages have been kept. Please try again or contact staff." :
      (error instanceof Error ? error.message : "The action failed. Please try again.").slice(0, 1500);
    if (i.deferred || i.replied) await i.editReply({ content, allowedMentions: noMentions }).catch(e => botError("error reply", e));
    else await i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: noMentions }).catch(e => botError("error reply", e));
  } finally { busy.delete(i.user.id); }
}

export async function startBot() {
  if (process.env.BOT_GATEWAY_ENABLED === "false") {
    botStatus.state = "standby";
    botStatus.message = "Workspace bot is paused to avoid duplicating the published bot.";
    logger.info("Discord gateway disabled in this environment; the published bot handles Discord events.");
    return;
  }
  if (!process.env.DISCORD_BOT_TOKEN) {
    botStatus.state = "needs_token";
    botStatus.message = "Bot built. Add DISCORD_BOT_TOKEN securely and enable Server Members and Message Content intents to connect.";
    logger.warn("Discord bot is waiting for DISCORD_BOT_TOKEN. The bot is not online.");
    return;
  }
  // Identify as the Discord iOS app so the bot shows the phone (mobile) status icon.
  Object.assign(DefaultWebSocketManagerOptions.identifyProperties, { os: "iOS", browser: "Discord iOS", device: "Discord iOS" });
  client = new Client({
    ...(process.env.BOT_LOW_MEMORY === "true" ? {
      makeCache: Options.cacheWithLimits({
        ...Options.DefaultMakeCacheSettings,
        MessageManager: 0,
        GuildMemberManager: { maxSize: 20, keepOverLimit: member => member.id === member.client.user?.id },
        UserManager: { maxSize: 40, keepOverLimit: user => user.id === user.client.user?.id },
        PresenceManager: 0, VoiceStateManager: 0,
        ReactionManager: 0, ReactionUserManager: 0,
      }),
      sweepers: { ...Options.DefaultSweeperSettings, messages: { interval: 60, lifetime: 60 } },
    } : {}),
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageTyping],
    partials: [Partials.GuildMember, Partials.User],
    allowedMentions: noMentions,
  });
  const bot = client;
  const memberQueues = new Map<string, Promise<void>>();
  const memberEvent = (id: string, fn: () => Promise<void>) => {
    const next = (memberQueues.get(id) ?? Promise.resolve()).then(fn).catch(e => botError("membership event", e));
    memberQueues.set(id, next);
    void next.finally(() => { if (memberQueues.get(id) === next) memberQueues.delete(id); });
  };
  bot.on(Events.InteractionCreate, i => { void interaction(i).catch(e => botError("interaction dispatch", e)); });
  bot.on(Events.GuildMemberAdd, member => {
    if (member.guild.id === config.guildId) {
      memberEvent(member.id, () => memberJoined(member));
      void enforceName(member, isStaff);
    }
  });
  bot.on(Events.GuildMemberUpdate, (_old, member) => {
    if (member.guild.id === config.guildId) void enforceName(member, isStaff);
  });
  bot.on(Events.UserUpdate, (_old, user) => {
    const member = bot.guilds.cache.get(config.guildId)?.members.cache.get(user.id);
    if (member) void enforceName(member, isStaff);
  });
  bot.on(Events.GuildMemberRemove, member => {
    if (member.guild.id === config.guildId) memberEvent(member.id, () => memberLeft(member));
  });
  bot.on(Events.MessageCreate, message => {
    if (message.guildId !== config.guildId || message.author.bot) return;
    void recordActivity(message.channelId, bot, {
      userId: message.author.id, owner: Boolean(message.member && isOwner(message.member)),
    }).catch(e => botError("message activity", e));
    void handleAiMessage(message).catch(() => logger.warn("AI ticket handling failed; check database and Discord channel permissions."));
    void prefixCommand(message).catch(async e => {
      botError("prefix command", e);
      await message.reply({ content: "Couldn't run that command. Please check the configured channel and bot permissions.", allowedMentions: noMentions }).catch(err => botError("prefix reply", err));
    });
  });
  bot.on(Events.TypingStart, typing => {
    if (typing.guild?.id === config.guildId && !typing.user.bot) void recordActivity(typing.channel.id, bot).catch(e => botError("typing activity", e));
  });
  bot.on(Events.Error, error => botError("gateway", error));
  bot.on(Events.ShardDisconnect, () => { botStatus.state = "reconnecting"; botStatus.message = "Reconnecting to Discord."; });
  bot.on(Events.ShardResume, () => { botStatus.state = "online"; botStatus.message = "Shock Market bot is online."; });
  bot.once(Events.ClientReady, async ready => {
    try {
      const guild = await ready.guilds.fetch(config.guildId);
      await guild.emojis.fetch();
      await db.insert(shockCounters).values({ guildId: guild.id, joins: guild.memberCount }).onConflictDoNothing();
      // Resolve seller names for the choices without ever mentioning or pinging them.
      const data = commands.map(c => c.toJSON());
      const vouch = data.find(c => c.name === "vouchformat");
      const option = vouch?.options?.find(o => o.name === "user");
      if (option && "choices" in option && option.choices) {
        for (const choice of option.choices) {
          const user = await ready.users.fetch(String(choice.value)).catch(() => null);
          if (user) choice.name = user.username;
        }
      }
      await ready.rest.put(Routes.applicationGuildCommands(ready.user.id, config.guildId), { body: data });
      await recoverTickets(guild);
      await grantTicketAccess(guild);
      await checkExistingConversations(guild);
      void sweepNames(guild, isStaff).then(n => n && logger.info({ renamed: n }, "Renamed members with shop/bio names"))
        .catch(e => botError("name sweep", e));
      ready.user.setActivity(idleStatus, { type: ActivityType.Watching });
      const watchTickets = createWatcher({
        openTickets: () => db.select({ id: shockTickets.id, username: shockTickets.username }).from(shockTickets)
          .where(and(eq(shockTickets.guildId, config.guildId), eq(shockTickets.status, "open"))),
        // discord.js drops `timestamps` from presences, so send the gateway presence update directly.
        // Discord shows its own elapsed timer under "Watching" from the start time.
        setStatus: (text, startedAt) => (ready.ws as unknown as { broadcast(packet: unknown): void }).broadcast({
          op: 3,
          d: {
            since: null, afk: false, status: "online",
            activities: [{ name: text, type: ActivityType.Watching, ...(startedAt ? { timestamps: { start: startedAt } } : {}) }],
          },
        }),
      });
      botStatus.state = "online";
      botStatus.message = "Shock Market bot is online.";
      logger.info("Shock Market bot connected; server commands registered.");
      let ticking = false;
      timer = setInterval(() => {
        if (ticking) return;
        ticking = true;
        void Promise.all([
          idleReminders(ready),
          watchTickets(),
          db.delete(shockDrafts).where(lt(shockDrafts.expiresAt, new Date())),
        ]).catch(e => botError("maintenance", e)).finally(() => { ticking = false; });
      }, 60_000);
      timer.unref();
    } catch (error) {
      botError("bot setup", error);
      botStatus.state = "setup_error";
      botStatus.message = "Bot login succeeded, but setup failed. Check the server ID, bot invite, permissions, and database schema.";
    }
  });
  try { await bot.login(process.env.DISCORD_BOT_TOKEN); }
  catch (error) {
    botError("bot login", error);
    botStatus.state = "login_error";
    botStatus.message = "Bot login failed. Check the bot token and enable Server Members and Message Content privileged intents.";
  }
}

export async function stopBot() {
  if (timer) clearInterval(timer);
  await client?.destroy();
}
