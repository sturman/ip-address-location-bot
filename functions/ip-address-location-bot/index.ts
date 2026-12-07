import { createBot, createWebhookHandler } from './bot';
import { botToken } from './config/config';

export const handler = createWebhookHandler(createBot(botToken));
