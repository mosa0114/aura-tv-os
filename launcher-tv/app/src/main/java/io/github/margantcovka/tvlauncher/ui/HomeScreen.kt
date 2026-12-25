package io.github.margantcovka.tvlauncher.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.margantcovka.tvlauncher.R
import io.github.margantcovka.tvlauncher.data.Catalog
import io.github.margantcovka.tvlauncher.data.LauncherTile
import io.github.margantcovka.tvlauncher.data.Section
import io.github.margantcovka.tvlauncher.data.TileAction
import io.github.margantcovka.tvlauncher.data.TileSpec
import kotlinx.coroutines.launch

private val sectionStyle = TextStyle(color = Tokens.textSecondary, fontSize = Tokens.sectionLabelSize, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold)
private val dockShape = RoundedCornerShape(24.dp)
private val dockBrush = Brush.verticalGradient(
    colors = listOf(Color(0x36FFFFFF), Color(0x1CFFFFFF), Color(0x14FFFFFF)),
)
private val dockBorder = Brush.verticalGradient(
    colors = listOf(Color(0x52FFFFFF), Color(0x22FFFFFF)),
)

private class MoveState(val section: Section, val keys: SnapshotStateList<String>, val original: List<String>, val key: String)

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun HomeScreen(
    catalog: Catalog?,
    spec: TileSpec,
    isHome: Boolean,
    homePresses: Int,
    backgroundColor: Color,
    onOpen: (LauncherTile) -> Unit,
    onAppInfo: (LauncherTile) -> Unit,
    onHide: (LauncherTile) -> Unit,
    onTogglePin: (LauncherTile) -> Unit,
    onReorder: (Section, List<String>) -> Unit,
    onOpenControlCenter: () -> Unit,
) {
    val gridState = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val requesters = remember { HashMap<String, FocusRequester>() }
    fun requester(key: String) = requesters.getOrPut(key) { FocusRequester() }

    var focusedKey by remember { mutableStateOf<String?>(null) }
    var menuTile by remember { mutableStateOf<LauncherTile?>(null) }
    var moving by remember { mutableStateOf<MoveState?>(null) }
    var restoreFocus by remember { mutableStateOf<String?>(null) }
    var restoreRequest by remember { mutableIntStateOf(0) }

    val pinnedTiles = catalog?.pinnedTiles().orEmpty()
    val sections: List<Pair<Section, List<LauncherTile>>> = Section.entries.mapNotNull { section ->
        val visible = catalog?.visible(section).orEmpty()
        val move = moving
        val tiles = if (move != null && move.section == section) {
            val byKey = visible.associateBy { it.key }
            move.keys.mapNotNull { byKey[it] }
        } else visible
        if (tiles.isEmpty()) null else section to tiles
    }

    val firstRowKeys = if (pinnedTiles.isNotEmpty()) {
        pinnedTiles.map { it.key }.toSet()
    } else {
        sections.firstOrNull()?.second?.take(Tokens.columns)?.map { it.key }.orEmpty().toSet()
    }
    val currentFirstRow by rememberUpdatedState(firstRowKeys)
    val inFirstRow by remember { derivedStateOf { focusedKey == null || focusedKey in currentFirstRow } }
    val focusedTile = catalog?.all?.firstOrNull { it.key == focusedKey }
        ?: pinnedTiles.firstOrNull()
        ?: sections.firstOrNull()?.second?.firstOrNull()

    val density = LocalDensity.current
    val isRtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val bringIntoView = remember(density) {
        RowAnchoredBringIntoView(
            isFirstRow = { focusedKey == null || focusedKey in currentFirstRow },
            firstRowTopPx = with(density) { Tokens.shelfHeight.toPx() },
            otherRowTopPx = with(density) { Tokens.scrolledRowTop.toPx() },
        )
    }

    fun focus(key: String?) {
        restoreFocus = key
        restoreRequest++
    }
    LaunchedEffect(restoreRequest) {
        if (restoreRequest == 0) return@LaunchedEffect
        withFrameNanos { }
        val key = restoreFocus
            ?: pinnedTiles.firstOrNull()?.key
            ?: sections.firstOrNull()?.second?.firstOrNull()?.key
            ?: return@LaunchedEffect
        runCatching { requester(key).requestFocus() }
    }

    fun backToTop() {
        menuTile = null
        moving = null
        scope.launch { gridState.animateScrollToItem(0) }
        focus(pinnedTiles.firstOrNull()?.key ?: sections.firstOrNull()?.second?.firstOrNull()?.key)
    }

    fun finishMove(save: Boolean) {
        val move = moving ?: return
        moving = null
        if (save && move.keys.toList() != move.original) onReorder(move.section, move.keys.toList())
        focus(move.key)
    }

    fun shift(delta: Int, clamp: Boolean) {
        val move = moving ?: return
        val from = move.keys.indexOf(move.key)
        var to = from + delta
        if (clamp) to = to.coerceIn(0, move.keys.lastIndex)
        if (to == from || to !in move.keys.indices) return
        move.keys.removeAt(from)
        move.keys.add(to, move.key)
    }

    val hasTiles = pinnedTiles.isNotEmpty() || sections.isNotEmpty()
    LaunchedEffect(hasTiles) { if (hasTiles && focusedKey == null) focus(null) }
    LaunchedEffect(homePresses) { if (homePresses > 0) backToTop() }
    BackHandler(enabled = menuTile == null && moving == null && (isHome || !inFirstRow)) { if (!inFirstRow) backToTop() }

    Box(
        Modifier
            .fillMaxSize()
            .onPreviewKeyEvent { event ->
                if (moving == null) {
                    if (event.type == KeyEventType.KeyDown && event.key == Key.Menu && menuTile == null) {
                        onOpenControlCenter()
                        return@onPreviewKeyEvent true
                    }
                    return@onPreviewKeyEvent false
                }
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent event.key != Key.Back
                if (event.nativeKeyEvent.repeatCount > 0 && event.key in confirmKeys) return@onPreviewKeyEvent true
                when (event.key) {
                    Key.DirectionLeft -> shift(if (isRtl) 1 else -1, clamp = false)
                    Key.DirectionRight -> shift(if (isRtl) -1 else 1, clamp = false)
                    Key.DirectionUp -> shift(-Tokens.columns, clamp = true)
                    Key.DirectionDown -> shift(Tokens.columns, clamp = true)
                    in confirmKeys -> finishMove(save = true)
                    Key.Back -> finishMove(save = false)
                    else -> return@onPreviewKeyEvent false
                }
                true
            },
    ) {
        TopShelf(focusedTile, inFirstRow, backgroundColor)

        when {
            catalog == null -> Unit
            !hasTiles -> BasicText(
                stringResource(R.string.no_apps),
                style = TextStyle(color = Tokens.textSecondary, fontFamily = InterDisplay),
                modifier = Modifier.align(Alignment.Center),
            )
            else -> CompositionLocalProvider(LocalBringIntoViewSpec provides bringIntoView) {
                LazyVerticalGrid(
                    columns = GridCells.Fixed(Tokens.columns),
                    state = gridState,
                    contentPadding = PaddingValues(start = Tokens.sidePadding, end = Tokens.sidePadding, bottom = Tokens.gridBottomSlack),
                    horizontalArrangement = Arrangement.spacedBy(Tokens.columnGap),
                    verticalArrangement = Arrangement.spacedBy(Tokens.rowGap),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }, contentType = "shelf") {
                        Spacer(Modifier.height(Tokens.shelfHeight - Tokens.rowGap))
                    }

                    // Apple TV Frosted Glass Dock (pinned favorite apps)
                    if (pinnedTiles.isNotEmpty()) {
                        item(key = "glass:dock", span = { GridItemSpan(maxLineSpan) }, contentType = "dock") {
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .background(dockBrush, dockShape)
                                    .border(1.dp, dockBorder, dockShape)
                                    .padding(horizontal = 20.dp, vertical = 18.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(Tokens.columnGap),
                                ) {
                                    pinnedTiles.forEachIndexed { idx, tile ->
                                        Tile(
                                            tile = tile,
                                            spec = spec,
                                            moving = false,
                                            position = idx,
                                            onFocused = { focusedKey = tile.key },
                                            onClick = { onOpen(tile) },
                                            onLongClick = { menuTile = tile },
                                            modifier = Modifier.weight(1f).focusRequester(requester(tile.key)),
                                        )
                                    }
                                    repeat((Tokens.columns - pinnedTiles.size).coerceAtLeast(0)) {
                                        Spacer(Modifier.weight(1f))
                                    }
                                }
                            }
                        }
                    }

                    sections.forEachIndexed { sectionIndex, (section, tiles) ->
                        if (sectionIndex > 0 || pinnedTiles.isNotEmpty()) {
                            item(key = "label:$section", span = { GridItemSpan(maxLineSpan) }, contentType = "label") {
                                BasicText(sectionTitle(section), style = sectionStyle, modifier = Modifier.padding(top = 4.dp))
                            }
                        }
                        itemsIndexed(tiles, key = { _, tile -> tile.key }, contentType = { _, _ -> "tile" }) { index, tile ->
                            Tile(
                                tile = tile,
                                spec = spec,
                                moving = moving?.key == tile.key,
                                position = index,
                                onFocused = { focusedKey = tile.key },
                                onClick = { onOpen(tile) },
                                onLongClick = { menuTile = tile },
                                modifier = Modifier.focusRequester(requester(tile.key)),
                            )
                        }
                    }
                }
            }
        }

        menuTile?.let { tile ->
            val close = { menuTile = null; focus(tile.key) }
            val isPinned = tile.key in catalog?.pinnedKeys.orEmpty()
            val pinLabel = stringResource(if (isPinned) R.string.menu_unpin else R.string.menu_pin)
            val moveLabel = stringResource(R.string.menu_move)
            val hideLabel = stringResource(R.string.menu_hide)
            val infoLabel = stringResource(R.string.menu_app_info)
            val cancelLabel = stringResource(R.string.menu_cancel)
            val options = buildList {
                if (tile.section == Section.APPS) {
                    add(MenuOption(pinLabel) {
                        menuTile = null
                        onTogglePin(tile)
                        if (!isPinned) {
                            scope.launch { gridState.animateScrollToItem(0) }
                        }
                        focus(tile.key)
                    })
                }
                if (!isPinned) {
                    add(MenuOption(moveLabel) {
                        menuTile = null
                        val keys = catalog?.visible(tile.section).orEmpty().map { it.key }
                        moving = MoveState(tile.section, mutableStateListOf(*keys.toTypedArray()), keys, tile.key)
                        focus(tile.key)
                    })
                }
                if (tile.hideable) {
                    add(MenuOption(hideLabel) {
                        menuTile = null
                        val siblings = catalog?.visible(tile.section).orEmpty()
                        val i = siblings.indexOfFirst { it.key == tile.key }
                        val next = siblings.getOrNull(i + 1) ?: siblings.getOrNull(i - 1)
                        onHide(tile)
                        focus(next?.key)
                    })
                }
                if (tile.action is TileAction.App) {
                    add(MenuOption(infoLabel) { close(); onAppInfo(tile) })
                }
                add(MenuOption(cancelLabel) { close() })
            }
            TileMenu(title = tile.title, options = options, onDismiss = { close() })
        }
    }
}

private val confirmKeys = setOf(Key.DirectionCenter, Key.Enter, Key.NumPadEnter)

@OptIn(ExperimentalFoundationApi::class)
private class RowAnchoredBringIntoView(
    private val isFirstRow: () -> Boolean,
    private val firstRowTopPx: Float,
    private val otherRowTopPx: Float,
) : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float =
        offset - if (isFirstRow()) firstRowTopPx else otherRowTopPx
}

@Composable
private fun sectionTitle(section: Section): String = when (section) {
    Section.APPS -> stringResource(R.string.section_apps)
    Section.SOURCES -> stringResource(R.string.section_sources)
    Section.MORE -> stringResource(R.string.section_more)
}
