import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { Bot, type BotOptions, type Update } from 'node-telegram-bot-api';
import { logger } from './logger';
import { help } from './middleware/help';
import { ip } from './middleware/ip';
import { start } from './middleware/start';

/**
 * Lambda's default timeout is 3s. Telegram must always get a 200 back, so calls to
 * the Bot API are not retried (a flood-wait retry would outlive the invocation and
 * make Telegram redeliver the update) and each call is bounded.
 */
const DEFAULT_BOT_OPTIONS: BotOptions = { maxRetries: 0, timeoutMs: 2_000 };

const OK_RESPONSE = {
  statusCode: 200,
  body: JSON.stringify({ message: 'function executed successfully' }),
};

export const createBot = (token: string, options: BotOptions = {}): Bot => {
  const bot = new Bot(token, { ...DEFAULT_BOT_OPTIONS, ...options });

  bot.command('start', start);
  bot.command('help', help);
  bot.on('message', ip);

  bot.catch((err, ctx) => {
    logger.error(`Ooops, encountered an error for update ${ctx.update.update_id}, ${JSON.stringify(ctx.message)}`, {
      err,
    });
  });

  return bot;
};

export const createWebhookHandler =
  (bot: Bot) =>
  async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    try {
      const body = JSON.parse(event.body ?? '') as Update;
      logger.info('body -->', { body });
      await bot.handleUpdate(body);
    } catch (error: unknown) {
      logger.error('error -->', { error });
    }
    // respond to Telegram that the webhook has been received.
    // if this is not sent, telegram will try to resend the webhook over and over again.
    return OK_RESPONSE;
  };
