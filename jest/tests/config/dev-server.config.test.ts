/**
 * @jest-environment node
 */
import {jest} from '@jest/globals';
import http, {type IncomingMessage} from 'node:http';
import type {AddressInfo} from 'node:net';
import util from 'node:util';
import webpack from 'webpack';
import type {Configuration} from 'webpack-dev-server';
import {importFresh} from '../../helpers/imports';

const deprecations: string[] = [];

// Jest sandboxes `process`, so its `warning` event never reaches the tests.
jest.spyOn( util, 'deprecate' ).mockImplementation( ( callback, message ) => {
	return new Proxy( callback, {
		apply( target, thisArg, args ) {
			deprecations.push( message );
			return Reflect.apply( target, thisArg, args );
		},
	} );
} );

const {default: WebpackDevServer} = await import( 'webpack-dev-server' );

type DevServer = InstanceType<typeof WebpackDevServer>;


/**
 * Start the server on a free local port, so a running dev server does not conflict.
 */
async function startServer( config: Configuration ): Promise<DevServer> {
	const compiler = webpack( {
		entry: {},
		infrastructureLogging: {level: 'none'},
		mode: 'development',
		stats: 'none',
	} );
	if ( null === compiler ) {
		throw new Error( 'Failed to create the webpack compiler.' );
	}
	const server = new WebpackDevServer( {...config, host: '127.0.0.1', port: 0}, compiler );
	await server.start();
	return server;
}


/**
 * Request the server's asset listing the way a browser does from another site.
 */
function requestCrossSite( server: DevServer, headers: http.OutgoingHttpHeaders ): Promise<IncomingMessage> {
	const {port} = server.server?.address() as AddressInfo;
	return new Promise( ( resolve, reject ) => {
		http.get( {
			headers: {...headers, 'Sec-Fetch-Site': 'cross-site'},
			host: '127.0.0.1',
			path: '/webpack-dev-server',
			port,
		}, response => {
			response.resume();
			response.on( 'end', () => resolve( response ) );
		} ).on( 'error', reject );
	} );
}


describe( 'dev-server.config', () => {
	let server: DevServer;

	beforeEach( async () => {
		deprecations.length = 0;
		server = await startServer( await importFresh<Configuration>( './config/dev-server.config' ) );
	} );

	afterEach( async () => {
		await server.stop();
	} );

	afterAll( () => {
		jest.restoreAllMocks();
	} );


	it( 'starts without deprecation warnings', () => {
		expect( deprecations ).toEqual( [] );
	} );


	it( 'shares responses with scripts of any origin', async () => {
		const response = await requestCrossSite( server, {
			Origin: 'https://example.com',
			'Sec-Fetch-Mode': 'cors',
		} );
		expect( response.statusCode ).toBe( 200 );
		expect( response.headers[ 'access-control-allow-origin' ] ).toBe( '*' );
	} );


	it( 'serves plain script tags of any origin', async () => {
		const response = await requestCrossSite( server, {'Sec-Fetch-Mode': 'no-cors'} );
		expect( response.statusCode ).toBe( 200 );
		expect( response.headers ).not.toHaveProperty( 'cross-origin-resource-policy' );
	} );
} );
