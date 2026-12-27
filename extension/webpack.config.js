const path = require('path');
const fs = require('fs');
const CopyPlugin = require('copy-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const ZipPlugin = require('zip-webpack-plugin');
const package = require('./package.json');
const webpack = require('webpack');
const TerserPlugin = require('terser-webpack-plugin');

// Remove .DS_Store files
function removeDSStore(dir) {
	const files = fs.readdirSync(dir);
	files.forEach(file => {
		const filePath = path.join(dir, file);
		if (fs.statSync(filePath).isDirectory()) {
			removeDSStore(filePath);
		} else if (file === '.DS_Store') {
			fs.unlinkSync(filePath);
		}
	});
}

module.exports = (env, argv) => {
	const isFirefox = env.BROWSER === 'firefox';
	const isSafari = env.BROWSER === 'safari';
	const isProduction = argv.mode === 'production';
	// `--env BRAND=quiet`: the same clipper for the Quiet app (src/brands/quiet).
	const quiet = env.BRAND === 'quiet' ? require('./src/brands/quiet/brand') : null;

	const getOutputDir = () => {
		if (isProduction) {
			return isFirefox ? 'dist_firefox' : (isSafari ? 'dist_safari' : 'dist');
		} else {
			return isFirefox ? 'dev_firefox' : (isSafari ? 'dev_safari' : 'dev');
		}
	};

	const outputDir = getOutputDir() + (quiet ? '_quiet' : '');
	const browserName = isFirefox ? 'firefox' : (isSafari ? 'safari' : 'chrome');

	const page = (name) => ({
		from: `src/${name}`,
		to: name,
		transform: (content) => quiet ? quiet.page(content.toString(), name) : content,
	});

	const mainConfig = {
		mode: argv.mode,
		entry: {
			popup: './src/core/popup.ts',
			settings: './src/core/settings.ts',
			highlights: './src/core/highlights.ts',
			'reader-page': './src/core/reader-view.ts',
			content: './src/content.ts',
			background: './src/background.ts',
			style: quiet ? './src/brands/quiet/style.scss' : './src/style.scss',
			highlighter: quiet ? './src/brands/quiet/highlighter.scss' : './src/highlighter.scss',
			reader: './src/reader.scss',
			'reader-script': './src/reader-script.ts'
		},
		output: {
			path: path.resolve(__dirname, outputDir),
			filename: '[name].js',
			module: false,
		},
		devtool: isProduction ? false : 'source-map',
		optimization: {
			minimize: true,
			minimizer: [
				new TerserPlugin({
					terserOptions: {
						mangle: false,
						compress: {
							defaults: true,
							global_defs: {
								DEBUG_MODE: !isProduction
							},
							unused: true,
							dead_code: true,
							passes: 2,
							ecma: 2020,
							module: false
						},
						format: {
							ascii_only: true,
							comments: false,
							ecma: 2020
						},
						module: false,
						toplevel: true,
						keep_classnames: true,
						keep_fnames: true
					},
					extractComments: {
						condition: /^\**!|@preserve|@license|@copyright/i,
						filename: 'THIRD_PARTY_NOTICES.txt',
						banner: 'Third-party license notices are in THIRD_PARTY_NOTICES.txt'
					}
				})
			],
			moduleIds: 'named',
			chunkIds: 'named'
		},
		experiments: {
			outputModule: false,
		},
		resolve: {
			extensions: ['.ts', '.js'],
			alias: {
				'./utils/browser-polyfill': path.resolve(__dirname, 'node_modules/webextension-polyfill/dist/browser-polyfill.min.js'),
				'../utils/browser-polyfill': path.resolve(__dirname, 'node_modules/webextension-polyfill/dist/browser-polyfill.min.js')
			}
		},
		module: {
			rules: [
				{
					test: /\.tsx?$/,
					use: [
						{
							loader: 'ts-loader',
							options: {
								compilerOptions: {
									module: 'ES2020'
								}
							}
						}
					],
					exclude: /node_modules/,
				},
				// getMessage() reads the locales from the bundle, not from the copies below.
				...(quiet ? [{
					test: /_locales[\\/][^\\/]+[\\/]messages\.json$/,
					use: [path.resolve(__dirname, 'src/brands/quiet/locale-loader.js')],
				}] : []),
				{
					test: /\.scss$/,
					use: [
						MiniCssExtractPlugin.loader,
						{
							loader: 'css-loader',
							options: {
								sourceMap: !isProduction
							}
						},
						{
							loader: 'sass-loader',
							options: {
								sourceMap: !isProduction
							}
						}
					]
				}
			]
		},
		plugins: [
			new CopyPlugin({
				patterns: [
					{ 
						from: isFirefox ? "src/manifest.firefox.json" : 
							  (isSafari ? "src/manifest.safari.json" : "src/manifest.chrome.json"), 
						to: "manifest.json",
						transform: (content) => quiet ? quiet.manifest(content.toString()) : content,
					},
					{ from: quiet ? "src/brands/quiet/popup.html" : "src/popup.html", to: "popup.html" },
					quiet ? { from: "src/brands/quiet/side-panel.html", to: "side-panel.html" } : page("side-panel.html"),
					page("settings.html"),
					page("highlights.html"),
					page("reader.html"),
					quiet ? { from: "src/brands/quiet/icons", to: "icons" } : { from: "src/icons", to: "icons" },
					{ from: "node_modules/webextension-polyfill/dist/browser-polyfill.min.js", to: "browser-polyfill.min.js" },
					{ from: "src/flatten-shadow-dom.js", to: "flatten-shadow-dom.js" },
					// providers embutidos: a lista local e a base, o fetch remoto so complementa
					{ from: "providers.json", to: "providers.json" },
					{
						from: 'src/_locales',
						to: '_locales',
						transform: (content, file) => quiet ? quiet.messages(content.toString(), path.basename(path.dirname(file))) : content,
					}
				],
			}),
			new MiniCssExtractPlugin({
				filename: '[name].css'
			}),
			{
				apply: (compiler) => {
					compiler.hooks.afterEmit.tap('RemoveDSStore', (compilation) => {
						removeDSStore(path.resolve(__dirname, outputDir));
					});
				}
			},
			new webpack.DefinePlugin({
				'process.env.NODE_ENV': JSON.stringify(argv.mode),
				'DEBUG_MODE': JSON.stringify(!isProduction),
				'APP_BRAND': JSON.stringify(quiet ? 'quiet' : 'corebrain')
			}),
			...(isProduction ? [
				new ZipPlugin({
					path: path.resolve(__dirname, 'builds'),
					filename: quiet ? `quiet-clipper-${quiet.VERSION}-${browserName}.zip` : `corebrain-clipper-${package.version}-${browserName}.zip`,
				})
			] : [])
		]
	};

	return [mainConfig];
};
