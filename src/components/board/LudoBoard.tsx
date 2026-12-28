import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { type GameEvent, type MatchState, getLegalMoves } from '@/engine';
import { colors, radii, shadows } from '@/theme/tokens';

import { BoardGrid } from './BoardGrid';
import { BOARD_GRID_SIZE, computeBoardPawnLayouts } from './board-layout';
import { PawnToken } from './PawnToken';

export interface LudoBoardProps {
  readonly state: MatchState;
  readonly boardSize: number;
  readonly lastEvents?: readonly GameEvent[];
  readonly onSelectPawn: (pawnId: string) => void;
  readonly onAnimationStateChange?: (animating: boolean) => void;
  readonly disabled?: boolean;
}

export function LudoBoard({
  state,
  boardSize,
  onSelectPawn,
  disabled = false,
}: LudoBoardProps) {
  const legalPawnIds = useMemo(() => {
    if (state.phase !== 'awaiting_move') {
      return new Set<string>();
    }
    return new Set(getLegalMoves(state).map((move) => move.pawnId));
  }, [state]);

  const layouts = useMemo(
    () => computeBoardPawnLayouts(state, legalPawnIds),
    [state, legalPawnIds]
  );

  const cellSize = boardSize / BOARD_GRID_SIZE;
  const pawnSize = Math.max(20, Math.round(cellSize * 0.92));

  return (
    <View style={[styles.frame, shadows.board]} testID="ludo-board-frame">
      <View
        style={[
          styles.surface,
          {
            width: boardSize,
            height: boardSize,
          },
        ]}
      >
        <BoardGrid size={boardSize} />
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {layouts.map((layout) => (
            <PawnToken
              key={layout.pawnId}
              pawnId={layout.pawnId}
              color={layout.color}
              centerX={layout.x * boardSize}
              centerY={layout.y * boardSize}
              size={pawnSize}
              stackScale={layout.scale}
              zIndex={layout.zIndex}
              isSelectable={layout.isSelectable}
              disabled={disabled}
              onPress={onSelectPawn}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    padding: 8,
    borderRadius: radii.md + 4,
    backgroundColor: colors.boardFrame,
    borderWidth: 2,
    borderColor: colors.boardFrameDark,
    borderBottomWidth: 6,
    alignSelf: 'center',
  },
  surface: {
    position: 'relative',
    borderRadius: radii.sm,
    overflow: 'visible',
  },
});
