import { isIP } from 'node:net';
import axios from 'axios';
import { EntityBuilder, type Context } from 'node-telegram-bot-api';
import { IpInfo } from '../types/ip.info';

export const ip = async (ctx: Context): Promise<void> => {
  const message = ctx.message;
  const text = message?.text;
  if (!message || text === undefined) {
    return;
  }

  const replyParameters = { reply_parameters: { message_id: message.message_id } };
  if (isIP(text) !== 0) {
    const ipInfo = await fetchIpInfo(text);
    const ipInfoText = JSON.stringify(ipInfo, null, 2);
    await ctx.reply({ ...new EntityBuilder().pre(ipInfoText, 'json').build(), ...replyParameters });
  } else {
    await ctx.reply({
      ...new EntityBuilder().code(text).plain(' is not a valid IP address').build(),
      ...replyParameters,
    });
  }
};

const fetchIpInfo = async (ipAddress: string): Promise<IpInfo> => {
  const response = await axios.get<IpInfo>(`https://ipwhois.app/json/${ipAddress}`);
  return response.data;
};
