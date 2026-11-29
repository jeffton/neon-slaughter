import json
import signal
import socket
import struct
import sys
import time

port = int(sys.argv[1])
connections = {}


def finish(*_):
    print(json.dumps(connections), flush=True)
    sys.exit(0)


signal.signal(signal.SIGTERM, finish)
with socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(0x0800)) as sock:
    sock.bind(('lo', 0))
    print('ready', flush=True)
    while True:
        packet, address = sock.recvfrom(65535)
        now = time.monotonic_ns() / 1e6
        if address[2] != socket.PACKET_HOST or packet[9] != socket.IPPROTO_TCP:
            continue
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
