'use strict';
const net = require('net');
const port = parseInt(process.env.FAKE_GUACD_PORT || '4823', 10);
net.createServer((socket) => {
    let buffer = '';
    let selected = false;
    socket.on('data', (chunk) => {
        buffer += chunk.toString();
        if (!buffer.includes(';')) return;
        if (!selected && buffer.includes('6.select')) {
            selected = true;
            socket.write('4.args,8.hostname,4.port,8.password,9.read-only,5.width,6.height,3.dpi;');
            buffer = '';
        } else if (buffer.includes('7.connect')) {
            socket.write('5.ready,5.test1;4.size,4.1280,3.800,2.96;4.sync,4.1234;');
            buffer = '';
        }
    });
    socket.on('error', () => {});
}).listen(port, '127.0.0.1', () => console.log('fake guacd on ' + port));
