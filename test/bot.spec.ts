import axios, { AxiosError, type AxiosResponse } from 'axios';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { Bot, Update } from 'node-telegram-bot-api';
import { createBot, createWebhookHandler } from '../functions/ip-address-location-bot/bot';
import { logger } from '../functions/ip-address-location-bot/logger';

const axiosGet = jest.spyOn(axios, 'get');
let loggerError: jest.SpyInstance;

beforeEach(() => {
  // never reach the real ipwho.is; tests opt in with mockResolvedValueOnce
  axiosGet.mockRejectedValue(new Error('unexpected network call in test'));
});

const LOOKUP_BUSY_TEXT = 'The IP lookup service is busy right now. Please try again later.';
const TOKEN = '123:test-token';
const CHAT = { id: 42, type: 'private' as const, first_name: 'Test' };
const FROM = { id: 42, is_bot: false, first_name: 'Test' };
const BOT_USER = {
  id: 1,
  is_bot: true,
  first_name: 'IP bot',
  username: 'ip_test_bot',
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
};

interface TelegramCall {
  method: string;
  body: Record<string, unknown>;
}

// The library sends file-less calls as application/x-www-form-urlencoded, with structured fields JSON-encoded.
const JSON_ENCODED_FIELDS = new Set(['chat_id', 'entities', 'reply_parameters']);

const decodeBody = (body: RequestInit['body']): Record<string, unknown> => {
  if (!(body instanceof URLSearchParams)) {
    return {};
  }
  return Object.fromEntries(
    [...body.entries()].map(([key, value]) => [key, JSON_ENCODED_FIELDS.has(key) ? JSON.parse(value) : value]),
  );
};

const telegramOk = (result: unknown): Response =>
  new Response(JSON.stringify({ ok: true, result }), { status: 200, headers: { 'content-type': 'application/json' } });

const telegramError = (errorCode: number, description: string): Response =>
  new Response(JSON.stringify({ ok: false, error_code: errorCode, description }), {
    status: errorCode,
    headers: { 'content-type': 'application/json' },
  });

const createFakeTelegram = (options: { failSendMessage?: boolean; failGetMeTimes?: number } = {}) => {
  const calls: TelegramCall[] = [];
  let getMeFailuresLeft = options.failGetMeTimes ?? 0;
  const fetchImpl = jest.fn((input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = url.split('/').pop() ?? '';
    const body = decodeBody(init?.body);
    calls.push({ method, body });
    if (method === 'getMe') {
      if (getMeFailuresLeft > 0) {
        getMeFailuresLeft -= 1;
        return Promise.resolve(telegramError(502, 'Bad Gateway'));
      }
      return Promise.resolve(telegramOk(BOT_USER));
    }
    if (options.failSendMessage) {
      return Promise.resolve(telegramError(400, 'Bad Request'));
    }
    const text = typeof body.text === 'string' ? body.text : '';
    return Promise.resolve(telegramOk({ message_id: 999, date: 0, chat: CHAT, text }));
  });
  return { calls, fetchImpl };
};

let updateId = 0;
const textUpdate = (text: string): Update => ({
  update_id: ++updateId,
  message: { message_id: 10, date: 0, chat: CHAT, from: FROM, text },
});

const commandUpdate = (text: string, commandLength = text.length): Update => ({
  update_id: ++updateId,
  message: {
    message_id: 11,
    date: 0,
    chat: CHAT,
    from: FROM,
    text,
    entities: [{ type: 'bot_command', offset: 0, length: commandLength }],
  },
});

const sentMessages = (calls: TelegramCall[]) => calls.filter(c => c.method === 'sendMessage').map(c => c.body);

describe('bot', () => {
  let bot: Bot;
  let telegram: ReturnType<typeof createFakeTelegram>;

  beforeEach(() => {
    telegram = createFakeTelegram();
    bot = createBot(TOKEN, { fetch: telegram.fetchImpl as unknown as typeof fetch });
    loggerError = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  });

  it('replies to /start with the welcome text', async () => {
    await bot.handleUpdate(commandUpdate('/start'));

    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ chat_id: CHAT.id, text: 'Welcome!\nJust send me any valid IP address' });
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('replies to a /start deep link with the welcome text', async () => {
    await bot.handleUpdate(commandUpdate('/start some-payload', '/start'.length));

    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe('Welcome!\nJust send me any valid IP address');
  });

  it('recovers on the next update when getMe fails during init', async () => {
    const flaky = createFakeTelegram({ failGetMeTimes: 1 });
    const flakyBot = createBot(TOKEN, { fetch: flaky.fetchImpl as unknown as typeof fetch });

    await flakyBot.handleUpdate(textUpdate('hello')).catch(() => undefined);
    await flakyBot.handleUpdate(textUpdate('hello'));

    const sent = sentMessages(flaky.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe('hello is not a valid IP address');
  });

  it('replies to /help with code-formatted IP examples', async () => {
    await bot.handleUpdate(commandUpdate('/help'));

    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    const text = sent[0].text as string;
    expect(text).toBe(
      'Just send me an IP address for which you would like to know a location e.g. \n12.34.43.21\n2606:4700:4700::1111',
    );
    expect(sent[0].entities).toEqual([
      { type: 'code', offset: text.indexOf('12.34.43.21'), length: '12.34.43.21'.length },
      { type: 'code', offset: text.indexOf('2606:4700:4700::1111'), length: '2606:4700:4700::1111'.length },
    ]);
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('looks up a valid IPv4 address and replies with a JSON pre block', async () => {
    const ipInfo = { ip: '8.8.8.8', success: true, country: 'United States' };
    axiosGet.mockResolvedValueOnce({ data: ipInfo });

    await bot.handleUpdate(textUpdate('8.8.8.8'));

    expect(axiosGet).toHaveBeenCalledWith('https://ipwho.is/8.8.8.8');
    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    const expectedText = JSON.stringify(ipInfo, null, 2);
    expect(sent[0]).toMatchObject({
      chat_id: CHAT.id,
      text: expectedText,
      entities: [{ type: 'pre', offset: 0, length: expectedText.length, language: 'json' }],
      reply_parameters: { message_id: 10 },
    });
  });

  it('looks up a valid IPv6 address', async () => {
    axiosGet.mockResolvedValueOnce({ data: { ip: '2606:4700:4700::1111' } });

    await bot.handleUpdate(textUpdate('2606:4700:4700::1111'));

    expect(axiosGet).toHaveBeenCalledWith('https://ipwho.is/2606:4700:4700::1111');
    expect(sentMessages(telegram.calls)).toHaveLength(1);
  });

  it('passes through an application-level lookup error such as a reserved range', async () => {
    const reserved = { ip: '192.168.1.1', success: false, message: 'Reserved range' };
    axiosGet.mockResolvedValueOnce({ data: reserved });

    await bot.handleUpdate(textUpdate('192.168.1.1'));

    expect(axiosGet).toHaveBeenCalledWith('https://ipwho.is/192.168.1.1');
    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(JSON.stringify(reserved, null, 2));
  });

  it('rejects text that is not an IP address with a code-formatted echo', async () => {
    await bot.handleUpdate(textUpdate('hello'));

    expect(axiosGet).not.toHaveBeenCalled();
    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      text: 'hello is not a valid IP address',
      entities: [{ type: 'code', offset: 0, length: 5 }],
      reply_parameters: { message_id: 10 },
    });
  });

  it('treats an unknown command as invalid IP input', async () => {
    await bot.handleUpdate(commandUpdate('/foo'));

    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe('/foo is not a valid IP address');
  });

  it('ignores messages without text', async () => {
    const photoUpdate = {
      update_id: ++updateId,
      message: { message_id: 12, date: 0, chat: CHAT, from: FROM, photo: [] },
    } as unknown as Update;

    await bot.handleUpdate(photoUpdate);

    expect(sentMessages(telegram.calls)).toHaveLength(0);
  });

  it('ignores edited messages', async () => {
    const edited = {
      update_id: ++updateId,
      edited_message: { message_id: 13, date: 0, edit_date: 1, chat: CHAT, from: FROM, text: '8.8.8.8' },
    } as unknown as Update;

    await bot.handleUpdate(edited);

    expect(axiosGet).not.toHaveBeenCalled();
    expect(sentMessages(telegram.calls)).toHaveLength(0);
  });

  it('replies that the lookup service is busy when the lookup is rate limited', async () => {
    axiosGet.mockRejectedValueOnce(
      new AxiosError('Request failed with status code 429', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 429,
      } as AxiosResponse),
    );

    await bot.handleUpdate(textUpdate('1.1.1.1'));

    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      chat_id: CHAT.id,
      text: LOOKUP_BUSY_TEXT,
      reply_parameters: { message_id: 10 },
    });
    expect(loggerError).toHaveBeenCalledWith('IP lookup failed', {
      ipAddress: '1.1.1.1',
      status: 429,
      error: 'Request failed with status code 429',
    });
  });

  it('replies that the lookup service is busy when the lookup fails without a response', async () => {
    axiosGet.mockRejectedValueOnce(new Error('socket hang up'));

    await bot.handleUpdate(textUpdate('8.8.4.4'));

    const sent = sentMessages(telegram.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(LOOKUP_BUSY_TEXT);
    expect(loggerError).toHaveBeenCalledWith('IP lookup failed', {
      ipAddress: '8.8.4.4',
      status: undefined,
      error: 'socket hang up',
    });
  });
});

describe('createWebhookHandler', () => {
  const event = (body: string | undefined): APIGatewayProxyEventV2 => ({ body }) as APIGatewayProxyEventV2;

  beforeEach(() => {
    loggerError = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    jest.spyOn(logger, 'info').mockImplementation(() => undefined);
  });

  it('dispatches the update and returns 200', async () => {
    const telegram = createFakeTelegram();
    const handler = createWebhookHandler(createBot(TOKEN, { fetch: telegram.fetchImpl as unknown as typeof fetch }));

    const result = await handler(event(JSON.stringify(textUpdate('hello'))));

    expect(result.statusCode).toBe(200);
    expect(sentMessages(telegram.calls)).toHaveLength(1);
  });

  it('returns 200 when the body is not valid JSON', async () => {
    const telegram = createFakeTelegram();
    const handler = createWebhookHandler(createBot(TOKEN, { fetch: telegram.fetchImpl as unknown as typeof fetch }));

    const result = await handler(event('not json'));

    expect(result.statusCode).toBe(200);
    expect(loggerError).toHaveBeenCalled();
  });

  it('returns 200 when replying to Telegram fails', async () => {
    const telegram = createFakeTelegram({ failSendMessage: true });
    const handler = createWebhookHandler(createBot(TOKEN, { fetch: telegram.fetchImpl as unknown as typeof fetch }));

    const result = await handler(event(JSON.stringify(textUpdate('hello'))));

    expect(result.statusCode).toBe(200);
    expect(loggerError).toHaveBeenCalled();
  });
});
