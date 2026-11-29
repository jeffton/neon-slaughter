import json
import signal
import socket
import struct
import sys
import time

port = int(sys.argv[1])
connections = {}
SO_TIMESTAMPNS_NEW = 64
SOL_PACKET = 263
PACKET_STATISTICS = 6
PACKET_IGNORE_OUTGOING = 23


def finish(*_):
    _, drops = struct.unpack('=II', sock.getsockopt(SOL_PACKET, PACKET_STATISTICS, 8))
    print(json.dumps({'connections': connections, 'captureDrops': drops}), flush=True)
    sys.exit(0)


signal.signal(signal.SIGTERM, finish)
with socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(0x0800)) as sock:
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1024 * 1024)
    sock.setsockopt(socket.SOL_SOCKET, SO_TIMESTAMPNS_NEW, 1)
    sock.setsockopt(SOL_PACKET, PACKET_IGNORE_OUTGOING, 1)
    sock.bind(('lo', 0))
    epoch_offset = time.time_ns() - time.monotonic_ns()
    print('ready', flush=True)
    while True:
        packet, control, _, address = sock.recvmsg(65535, socket.CMSG_SPACE(16))
        if address[2] != socket.PACKET_HOST or packet[9] != socket.IPPROTO_TCP:
            continue
        seconds, nanos = next(struct.unpack('=qq', data) for level, kind, data in control
                             if level == socket.SOL_SOCKET and kind == SO_TIMESTAMPNS_NEW)
        now = (seconds * 10**9 + nanos - epoch_offset) / 1e6
        offset = (packet[0] & 15) * 4
        source, dest, seq = struct.unpack_from('!HHI', packet, offset)
        if source != port:
            continue
        header = offset + (packet[offset + 12] >> 4) * 4
        payload = packet[header:struct.unpack_from('!H', packet, 2)[0]]
        if payload.startswith(b'HTTP/1.1 101 '):
            connections[dest] = []
        if dest in connections and payload:
            connections[dest].append([now, seq, len(payload)])
