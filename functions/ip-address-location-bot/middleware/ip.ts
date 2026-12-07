import { isIP } from 'node:net';
import axios, { isAxiosError } from 'axios';
import { EntityBuilder, type Context } from 'node-telegram-bot-api';
import { logger } from '../logger';
import { IpInfo } from '../types/ip.info';

const LOOKUP_BUSY_TEXT = 'The IP lookup service is busy right now. Please try again later.';

export const ip = async (ctx: Context): Promise<void> => {
  const message = ctx.message;
  const text = message?.text;
  if (!message || text === undefined) {
    return;
  }

  const replyParameters = { reply_parameters: { message_id: message.message_id } };
  if (isIP(text) === 0) {
    await ctx.reply({
      ...new EntityBuilder().code(text).plain(' is not a valid IP address').build(),
      ...replyParameters,
    });
    return;
  }

  const ipInfo = await fetchIpInfo(text);
  if (ipInfo === undefined) {
    await ctx.reply({ text: LOOKUP_BUSY_TEXT, ...replyParameters });
    return;
  }
  const ipInfoText = JSON.stringify(ipInfo, null, 2);
  await ctx.reply({ ...new EntityBuilder().pre(ipInfoText, 'json').build(), ...replyParameters });
};

/** Returns `undefined` when the lookup fails, after logging why. */
const fetchIpInfo = async (ipAddress: string): Promise<IpInfo | undefined> => {
  try {
    const response = await axios.get<IpInfo>(`https://ipwhois.app/json/${ipAddress}`);
    return response.data;
  } catch (error: unknown) {
    logger.error('IP lookup failed', {
      ipAddress,
      status: isAxiosError(error) ? error.response?.status : undefined,
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
};
