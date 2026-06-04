window.RunctxBridge = window.RunctxBridge || {};

const RUNCTX_BRIDGE_NEXT_RESULT_URL = 'http://127.0.0.1:8765/next-result';

window.RunctxBridge.HttpBridgeTransport = {
  async readNextResult() {
    const logger = window.RunctxBridge.Logger;

    try {
      const response = await fetch(`${RUNCTX_BRIDGE_NEXT_RESULT_URL}?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
      });

      if (!response.ok) {
        logger.warn('Bridge fetch returned non-OK response', response.status);
        return null;
      }

      const data = await response.json();
      if (!data?.result || !data?.hash) return null;

      logger.info('Bridge result received', {
        hash: data.hash,
        length: String(data.result).length,
      });

      return {
        hash: String(data.hash),
        result: String(data.result),
      };
    } catch (error) {
      logger.warn('Bridge fetch failed', error);
      return null;
    }
  },
};
