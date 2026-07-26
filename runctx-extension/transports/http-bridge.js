window.RunctxBridge = window.RunctxBridge || {};

window.RunctxBridge.HttpBridgeTransport = {
  async getResult() {
    const logger = window.RunctxBridge.Logger;

    try {
      const response = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          { type: 'RUNCTX_BRIDGE_GET_RESULT' },
          (res) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else if (res?.error) {
              reject(new Error(res.error));
            } else {
              resolve(res);
            }
          }
        );
      });

      const data = response.data;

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
      logger.error('Bridge getResult failed', error);
      return null;
    }
  },

  async consumeResult() {
    const logger = window.RunctxBridge.Logger;

    try {
      const response = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          { type: 'RUNCTX_BRIDGE_CONSUME_RESULT' },
          (res) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else if (res?.error) {
              reject(new Error(res.error));
            } else {
              resolve(res);
            }
          }
        );
      });

      if (!response.ok) {
        logger.warn('Bridge consume failed', response.status);
        return false;
      }

      logger.info('Bridge result consumed');
      return true;
    } catch (error) {
      const message = String(error?.message || '');
      logger.error('Bridge consume failed', error);
      return false;
    }
  },
};
