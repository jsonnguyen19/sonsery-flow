window.RunctxBridge = window.RunctxBridge || {};

const RUNCTX_BRIDGE_RESULT_URL = 'http://127.0.0.1:8765/result';
const RUNCTX_BRIDGE_CONSUME_URL = 'http://127.0.0.1:8765/result/consume';

window.RunctxBridge.HttpBridgeTransport = {
  async getResult() {
    const logger = window.RunctxBridge.Logger;

    try {
      const response = await fetch(`${RUNCTX_BRIDGE_RESULT_URL}?t=${Date.now()}`, {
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

      if (!data?.result || !data?.hash) {
        return null;
      }

      logger.info('Bridge result received', {
        hash: data.hash,
        length: String(data.result).length,
      });

      return {
        hash: String(data.hash),
        result: String(data.result),
      };
    } catch (error) {
      const message = String(error?.message || '');

      if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
        return null;
      }

      logger.error('Bridge fetch failed unexpectedly', error);
      return null;
    }
  },

  async consumeResult() {
    const logger = window.RunctxBridge.Logger;

    try {
      const response = await fetch(RUNCTX_BRIDGE_CONSUME_URL, {
        method: 'POST',
        cache: 'no-store',
      });

      if (!response.ok) {
        logger.warn('Bridge consume failed', response.status);
        return false;
      }

      logger.info('Bridge result consumed');
      return true;
    } catch (error) {
      const message = String(error?.message || '');
      if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
        return false;
      }
      logger.error('Bridge consume failed unexpectedly', error);
      return false;
    }
  },
};
