/**
 * Pikafish《中国象棋程序竞赛规则》公开棋例中的循环局面用例。
 * 每个用例给出 FEN、完整循环着法和期望结果。
 */
export const repetitionCases = [
  {
    name: '例1 双方允许循环，判和',
    fen: '4k4/9/2c2an2/4c4/6R2/9/9/4B4/4A4/3K1AB2 w',
    moves: 'g5e5 f7e8 e5g5 e8f7 g5e5 f7e8 e5g5 e8f7',
    status: 'draw',
    winner: null,
  },
  {
    name: '例4 黑方长捉红车，黑负',
    fen: '4k3c/9/4bn2n/8c/6R2/6P2/9/9/9/3K5 w',
    moves: 'g5i5 i6f6 i5g5 f6i6 g5i5 i6f6 i5g5 f6i6',
    status: 'perpetual-chase',
    winner: 'w',
  },
  {
    name: '例6 红方长捉黑卒，红负',
    fen: '5k3/9/9/9/9/3C5/9/4B4/3K5/2p6 w',
    moves: 'd1e1 c0d0 e1d1 d0c0 d1e1 c0d0 e1d1 d0c0',
    status: 'perpetual-chase',
    winner: 'b',
  },
  {
    name: '例8 红方长捉黑炮，红负',
    fen: '4kr3/4c4/7R1/4P4/9/9/4C4/9/9/4K4 w',
    moves: 'h7h8 e8e7 h8h7 e7e8 h7h8 e8e7 h8h7 e7e8',
    status: 'perpetual-chase',
    winner: 'b',
  },
  {
    name: '例10 双方长将，判和',
    fen: '9/3rkr3/2c1ca3/9/9/9/9/9/4A4/3KC4 w',
    moves: 'e1d2 e7d7 d2e1 d7e7 e1d2 e7d7 d2e1 d7e7',
    status: 'draw',
    winner: null,
  },
  {
    name: '例11 红方长将，红负',
    fen: '4k4/9/9/9/4C4/9/4r4/4C4/9/4K1B2 w',
    moves: 'e5f5 e3f3 f5e5 f3e3 e5f5 e3f3 f5e5 f3e3',
    status: 'perpetual-check',
    winner: 'b',
  },
  {
    name: '例12 红方长将，红负',
    fen: '3k5/2R6/9/9/9/9/9/9/6r2/4K1N2 w',
    moves: 'c8c9 d9d8 c9c8 d8d9 c8c9 d9d8 c9c8 d8d9',
    status: 'perpetual-check',
    winner: 'b',
  },
  {
    name: '例13 红方长将，红负',
    fen: '5k3/9/9/9/9/9/9/9/2p6/3KR1Bc1 w',
    moves: 'e0f0 f9e9 f0e0 e9f9 e0f0 f9e9 f0e0 e9f9',
    status: 'perpetual-check',
    winner: 'b',
  },
  {
    name: '例14 双方长捉，判和',
    fen: '3a1kb2/4a4/8b/9/4n4/2R6/9/4B4/9/4K4 w',
    moves: 'c4c5 e5d3 c5d5 d3b4 d5d4 b4c6 d4c4 c6e5 c4c5 e5d3 c5d5 d3b4 d5d4 b4c6 d4c4 c6e5',
    status: 'draw',
    winner: null,
  },
  {
    name: '例18 红方长捉黑炮，红负',
    fen: '4k4/9/4n4/1c2N1c2/4N4/6P2/9/9/9/4K4 w',
    moves: 'e6g5 e7c6 g5e6 c6e7 e6g5 e7c6 g5e6 c6e7',
    status: 'perpetual-chase',
    winner: 'b',
  },
  {
    name: '例22 黑方长捉红炮，黑负',
    fen: '3k5/9/9/9/5r3/9/4n4/9/4AC3/3A1K3 w',
    moves: 'f1f2 e3d1 f2f1 d1e3 f1f2 e3d1 f2f1 d1e3',
    status: 'perpetual-chase',
    winner: 'w',
  },
];
