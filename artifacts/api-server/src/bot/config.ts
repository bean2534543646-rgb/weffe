export const config = {
  guildId: "1546266739057234002",
  welcomeChannelId: "1546606838718398514",
  ownerRoleId: "1546617510936445008",
  ownerUserIds: ["1462534029516603462"] as readonly string[],
  staffRoleId: "1546617374202007696",
  // Mentioned in every new ticket's header, together with the staff role.
  extraPingRoleIds: ["1572042925305635017", "1546617330283454494", "1575676411698487447"] as readonly string[],
  // Can see and write in every ticket, like staff.
  ticketAccessUserIds: ["369229188525457409"] as readonly string[],
  vouchChannelId: "1546492106686599198",
  dealChannelId: "1546492661429440562",
  tosChannelId: "1549230191836930132",
  vouchUsers: ["1532181198770536480", "656661991397785612"],
  color: 0x122c6a,
  idleMs: 15 * 60 * 1000,
  redAfterMs: 5 * 60 * 1000,
  closeAfterRedMs: 5 * 60 * 1000,
} as const;

export const categories = {
  nitro: { label: "Nitro", emoji: "NITRO", parent: "1571409772362866770" },
  deco: { label: "Decoration/Effect/Nameplate", emoji: "decor_deshi~1", parent: "1571410133261754368" },
  exchange: { label: "Exchange", emoji: "exchange", parent: "1571410209866387650" },
  boost: { label: "Server Boost", emoji: "server_boost", parent: "1571410277914644540" },
  other: { label: "Other", emoji: "other", parent: "1571410517921243146" },
  problem: { label: "Problem Report", emoji: "report", parent: "1571410400669466644" },
  giveaway: { label: "Claim Giveaway", emoji: "giveaway", parent: "1571410472866025612" },
} as const;
export type Category = keyof typeof categories;
export const isCategory = (s: string): s is Category => Object.hasOwn(categories, s);

export const decorationTypes = [
  { label: "Decoration", value: "Decoration", description: "Avatar decoration", emoji: "decor_deshi~1" },
  { label: "Effect", value: "Effect", description: "Profile effect", emoji: "decor_deshi~1" },
  { label: "Nameplate", value: "Nameplate", description: "Profile nameplate", emoji: "staffcard" },
  { label: "Full Pack", value: "Full Pack", description: "Decoration + effect + nameplate", emoji: "decor_deshi~1" },
];

export const tos = `# **Shock Market | Terms of Service**

Welcome to **Shock Market**. Our goal is to provide a **secure**, **professional**, and **trustworthy** environment for all members. By remaining in our server or using any of our services, you acknowledge and accept the rules listed below, along with **Discord's Terms of Service** and **Community Guidelines**.

# **Purchases & Refund Policy**
> • Please make sure you understand what you are purchasing before sending payment.
> • Once an order has been completed and the product has been delivered, the payment is considered **final**.
> • Refunds are only considered when specifically approved by Shock Market staff.
> • If a product comes with a warranty, the warranty conditions must be respected for it to remain valid.

# **Community Rules**
> • Keep all content appropriate and suitable for the server.
> • Scamming, fraud, impersonation, harassment, discrimination, or threatening other members is not allowed.
> • Sharing someone's private information, IP address, or other personal information is strictly forbidden.
> • Unapproved advertisements, promotions, or server invites are not permitted.
> • Attempts to exploit, manipulate, or abuse Shock Market services may result in immediate action from staff.

-# Depending on the situation, violations may result in a warning, timeout, kick, or permanent ban.

# **Transaction Rules**
> • Our prices are listed in **USD** unless otherwise specified.
> • **LTC** is our primary accepted payment method. If you need assistance with a conversion, contact a staff member through a ticket.
> • After an order has been successfully delivered, Shock Market cannot be held responsible for problems caused by the buyer or events outside our control.
> • Buyers should verify their order before confirming that the transaction is complete.
> • Fraudulent payments, chargebacks, or other attempts to abuse our payment system may result in a permanent ban.

# **Agreement**
> • Using Shock Market's services means that you have read and accepted these terms.
> • Staff members have the right to take appropriate action when these rules are broken.
> • These Terms of Service may be changed or updated by Shock Market at any time.

# before any purchase in a ticket, we will make you read this, if you say “I already know” we consider you know the tos and if a product doesn’t work well that’s not our problem.`;
