window.RunctxBridge = window.RunctxBridge || {};

const RUNCTX_BRIDGE_NEXT_RESULT_URL = 'http://127.0.0.1:8765/next-result';
const RUNCTX_BRIDGE_PEEK_RESULT_URL = 'http://127.0.0.1:8765/result';
const RUNCTX_BRIDGE_LOG_URL = 'http://127.0.0.1:8765/log';

window.RunctxBridge.HttpBridgeTransport = {
  async log(event, data = {}) {
    try {
      await fetch(RUNCTX_BRIDGE_LOG_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          event,
          ts: Date.now(),
          ...data,
        }),
      });
    } catch {}
  },

  async readNextResult() {
    const logger = window.RunctxBridge.Logger;

    try {
      const response = await fetch(`${RUNCTX_BRIDGE_NEXT_RESULT_URL}?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
      });

      if (!response.ok) {
        if (response.status >= 500) {
          logger.warn('Bridge fetch returned server error', response.status);
        }
        return null;
      }

      const data = await response.json();
      await this.log(data?.result && data?.hash ? 'BRIDGE_RESULT_RECEIVED' : 'BRIDGE_RESULT_EMPTY', { consume: true,
        hash: data?.hash ? String(data.hash) : '',
        length: data?.result ? String(data.result).length : 0,
        consumed: Boolean(data?.consumed),
      });

      if (!data?.result || !data?.hash) {
        return {
          available: true,
          hash: '',
          result: '',
        };
      }

      logger.info('Bridge result received', {
        hash: data.hash,
        length: String(data.result).length,
      });

      return {
        available: true,
        hash: String(data.hash),
        result: String(data.result),
      };
    } catch (error) {
      const message = String(error?.message || '');

      if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
        return { available: false, hash: '', result: '' };
      }

      logger.error('Bridge fetch failed unexpectedly', error);
      return { available: false, hash: '', result: '' };
    }
  },

  async peekResult() {
    const logger = window.RunctxBridge.Logger;
    try {
      const response = await fetch(`${RUNCTX_BRIDGE_PEEK_RESULT_URL}?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (!data?.result || !data?.hash) return null;
      return {
        available: true,
        hash: String(data.hash),
        result: String(data.result),
      };
    } catch (error) {
      const message = String(error?.message || '');
      if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
        return { available: false, hash: '', result: '' };
      }
      logger.error('Bridge peek failed unexpectedly', error);
      return { available: false, hash: '', result: '' };
    }
  },
};
