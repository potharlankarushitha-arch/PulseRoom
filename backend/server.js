const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());
app.get('/', (req, res) => {
  res.send('PulseRoom signaling server is running');
});


const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('join-room', ({ roomId, username }) => {
    socket.join(roomId);
    socket.to(roomId).emit('user-joined', { id: socket.id, username });

    socket.on('signal', (data) => {
      io.to(data.to).emit('signal', { from: socket.id, signal: data.signal });
    });

    socket.on('draw', (drawData) => {
      socket.to(roomId).emit('draw', drawData);
    });

    socket.on('clear-board', () => {
      socket.to(roomId).emit('clear-board');
    });

    socket.on('chat-message', (msg) => {
      io.to(roomId).emit('chat-message', msg);
    });
    socket.on('emoji-reaction', ({ roomId, emoji, sender }) => {
  socket.to(roomId).emit('emoji-reaction', { emoji, sender });
});


    socket.on('encrypted-file', (payload) => {
      socket.to(payload.roomId).emit('encrypted-file', payload);
    });

    socket.on('disconnect', () => {
      socket.to(roomId).emit('user-left', socket.id);
    });
  });
});

server.listen(5000, () => {
  console.log('PulseRoom server running on http://localhost:5000');
});
