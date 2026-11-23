import { MessageFlags, type StringSelectMenuInteraction, type ModalSubmitInteraction, type ButtonInteraction } from "discord.js";
import { db, shockDrafts, type WizardData } from "@workspace/db";
import { eq } from "drizzle-orm";
import { categories, decorationTypes, isCategory } from "./config";
import { buttonRow, embed, emojiText, modal, noMentions, select, ticketCategorySelect } from "./ui";
import { getDraft, newDraft, saveDraft } from "./store";
import { openTicket } from "./tickets";

type Interaction = StringSelectMenuInteraction | ModalSubmitInteraction | ButtonInteraction;

function screen(i: Interaction, id: string, data: WizardData) {
  const guild = i.guild!;
  const customId = `sm:w:${id}:${data.stage}`;
  let prompt = "";
  let options: { label: string; value: string; emoji?: string; description?: string }[] = [];
  if (data.stage === "warranty") {
    prompt = "Which warranty do you want?";
    options = [
      { label: "Full warranty", value: "Full warranty", emoji: "yes" },
      { label: "No warranty", value: "No warranty", emoji: "ADno" },
    ];
  } else if (data.stage === "types") {
    prompt = `${emojiText(guild, "decor_deshi~1")} Decorations`.trim();
    options = decorationTypes;
  } else if (data.stage === "quantity") {
    prompt = `${emojiText(guild, "box_stock")} Quantity`.trim();
    options = Array.from({ length: data.category === "deco" ? 6 : 5 }, (_, n) => ({
      label: `${n + 1}x`, value: `${n + 1}x`, emoji: "box_stock",
    }));
  } else if (data.stage === "boostproduct") {
    prompt = "Which Server Boost package do you want?";
    options = [
      { label: "14x Server Boost · 1 month", value: "14x Server Boost · 1 month", emoji: "NITRO" },
      { label: "14x Server Boost · 3 months", value: "14x Server Boost · 3 months", emoji: "NITRO" },
    ];
  } else if (data.stage === "payment") {
    prompt = `${emojiText(guild, "card")} Payment method?`.trim();
    options = [{ label: "Crypto", value: "Crypto", emoji: "S2L_Crypto" }];
  } else if (data.stage === "wantbutton") {
    return { embeds: [embed("Exchange").setDescription("Next: what crypto would you like?")],
      components: [buttonRow(customId, "Choose the crypto you want")], allowedMentions: noMentions };
  } else throw new Error("This form has already been submitted. Choose a category again.");
  return {
    embeds: [embed(prompt)],
    components: [select(guild, customId, data.stage === "types" ? "Select one or more…" : "Choose an option…", options, data.stage === "types")],
    allowedMentions: noMentions,
  };
}

async function show(i: Interaction, id: string, data: WizardData) {
  await saveDraft(id, data);
  const payload = screen(i, id, data);
  if (i.isModalSubmit()) return i.reply({ ...payload, flags: MessageFlags.Ephemeral });
  return i.update(payload);
}

export async function startWizard(i: StringSelectMenuInteraction) {
  if (!i.guild || !i.inGuild()) throw new Error("Tickets are only available in Shock Market.");
  const category = i.values[0]!;
  if (category === "reset") return i.reply({ content: "Selection reset. Choose a category whenever you're ready.", flags: MessageFlags.Ephemeral });
  if (!isCategory(category)) throw new Error("Unknown ticket category.");
  const { id, data } = await newDraft(i.guild.id, i.user.id, { category, stage: "start", details: {} });
  if (category === "other" || category === "giveaway") {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const channel = await openTicket(i.guild, await i.guild.members.fetch(i.user.id), category, { Details: category === "giveaway" ? "Claim giveaway" : "Other request" });
    await db.delete(shockDrafts).where(eq(shockDrafts.id, id));
    return i.editReply(`Your ticket is ready: ${channel}`);
  }
  if (category === "exchange" || category === "problem") {
    data.stage = category === "exchange" ? "have" : "support";
    await saveDraft(id, data);
    return i.showModal(modal(`sm:w:${id}:${data.stage}`, category === "exchange" ? "Exchange" : "Problem Report", [
      category === "exchange" ? { id: "have", label: "What crypto do you have?" } :
        { id: "details", label: "Please type what you need help with", paragraph: true, max: 1000 },
    ]));
  }
  data.stage = category === "nitro" ? "warranty" : category === "deco" ? "types" : "quantity";
  await saveDraft(id, data);
  return i.reply({ ...screen(i, id, data), flags: MessageFlags.Ephemeral });
}

export async function wizardStep(i: Interaction) {
  const [, , id, stage] = i.customId.split(":");
  if (!i.guild) throw new Error("Server unavailable.");
  let draft;
  try {
    draft = await getDraft(id!, i.guild.id, i.user.id);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("This form expired or belongs to someone else")) {
      return i.reply({
        content: "That ticket form expired. Choose a category below to start a fresh one.",
        components: [ticketCategorySelect(i.guild)],
        flags: MessageFlags.Ephemeral,
        allowedMentions: noMentions,
      });
    }
    throw error;
  }
  const data = draft.data;
  if (data.stage !== stage) throw new Error("That step is no longer active. Use the most recent form.");
  if (i.isButton() && stage === "wantbutton") {
    data.stage = "want";
    await saveDraft(id!, data);
    return i.showModal(modal(`sm:w:${id}:want`, "Exchange", [{ id: "want", label: "What crypto would you like?" }]));
  }
  if (i.isModalSubmit()) {
    if (stage === "support") {
      data.details.Details = i.fields.getTextInputValue("details");
      return finish(i, id!, data);
    }
    if (stage === "have") {
      data.details["Crypto you have"] = i.fields.getTextInputValue("have");
      data.stage = "wantbutton";
      return show(i, id!, data);
    }
    if (stage === "want") {
      data.details["Crypto you want"] = i.fields.getTextInputValue("want");
      return finish(i, id!, data);
    }
    if (stage === "names") {
      for (let n = 0; n < (data.types?.length ?? 0); n++) {
        data.details[`${data.types![n]} name`] = i.fields.getTextInputValue(`name${n}`);
      }
      data.details.Product = (data.types ?? []).join(" + ");
      data.stage = "quantity";
      return show(i, id!, data);
    }
    throw new Error("Unexpected form.");
  }
  if (!i.isStringSelectMenu()) throw new Error("Choose an option from the menu.");
  const value = i.values[0]!;
  if (stage === "types") {
    if (i.values.some(v => !decorationTypes.some(t => t.value === v))) throw new Error("Unknown decoration type.");
    data.types = i.values;
    data.stage = "names";
    await saveDraft(id!, data);
    return i.showModal(modal(`sm:w:${id}:names`, "Name your decorations", data.types.map((type, n) => ({
      id: `name${n}`, label: `${type} — Name?`, max: 200,
    }))));
  }
  if (stage === "warranty") {
    if (!["Full warranty", "No warranty"].includes(value)) throw new Error("Invalid warranty.");
    data.details.Warranty = value;
    data.details.Product = `Nitro (${value})`;
    data.stage = "quantity";
  } else if (stage === "quantity") {
    if (!new RegExp(`^[1-${data.category === "deco" ? 6 : 5}]x$`).test(value)) throw new Error("Invalid quantity.");
    data.details.Quantity = value;
    data.stage = data.category === "boost" ? "boostproduct" : "payment";
  } else if (stage === "boostproduct") {
    if (!["14x Server Boost · 1 month", "14x Server Boost · 3 months"].includes(value)) throw new Error("Invalid package.");
    data.details.Product = value;
    data.stage = "payment";
  } else if (stage === "payment") {
    if (value !== "Crypto") throw new Error("Only Crypto is available.");
    // Present the same method / quantity / product / amount order as the reference.
    data.details = {
      Method: "Crypto", Quantity: data.details.Quantity ?? "1x", Product: data.details.Product ?? categories[data.category as keyof typeof categories].label,
      Amount: "Discuss in ticket",
      ...Object.fromEntries(Object.entries(data.details).filter(([key]) => !["Method", "Quantity", "Product", "Amount"].includes(key))),
    };
    return finish(i, id!, data);
  } else throw new Error("Unexpected step.");
  return show(i, id!, data);
}

async function finish(i: Interaction, id: string, data: WizardData) {
  if (!i.guild || !isCategory(data.category)) throw new Error("Invalid ticket.");
  if (i.isStringSelectMenu() || i.isButton()) {
    await i.update({ content: "Creating your private ticket…", embeds: [], components: [] });
  } else await i.deferReply({ flags: MessageFlags.Ephemeral });
  data.stage = "submitting";
  await saveDraft(id, data);
  try {
    const channel = await openTicket(i.guild, await i.guild.members.fetch(i.user.id), data.category, data.details);
    await db.delete(shockDrafts).where(eq(shockDrafts.id, id));
    return i.editReply({ content: `Your ticket is ready: ${channel}`, embeds: [], components: [] });
  } catch (error) {
    // Keep entered details; the user can retry by selecting the category again.
    data.stage = "failed";
    await saveDraft(id, data);
    throw error;
  }
}
