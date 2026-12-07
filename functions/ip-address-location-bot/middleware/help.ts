import { EntityBuilder, type Context } from 'node-telegram-bot-api';

const helpText = new EntityBuilder()
  .plain('Just send me an IP address for which you would like to know a location e.g. \n')
  .code('12.34.43.21')
  .plain('\n')
  .code('2606:4700:4700::1111')
  .build();

export const help = async (ctx: Context): Promise<void> => {
  await ctx.reply(helpText);
};
