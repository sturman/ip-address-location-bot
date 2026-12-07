import type { Context } from 'node-telegram-bot-api';

const startText = `Welcome!
Just send me any valid IP address`;

export const start = async (ctx: Context): Promise<void> => {
  await ctx.reply(startText);
};
