const path = require('path');
const { messages } = require('./brand');

/** The texts bundled into the scripts, in Quiet's words: the same change the copied locales get. */
module.exports = function (source) {
	return messages(source, path.basename(path.dirname(this.resourcePath)));
};
