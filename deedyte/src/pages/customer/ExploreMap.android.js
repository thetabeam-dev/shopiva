import { useRef } from 'react';
import { FlatList } from 'react-native-gesture-handler';
import ExploreMapShell from './ExploreMapShell';
import ExploreMapSurface from './ExploreMapSurface';
import { useExploreMapController } from './exploreMapCommon';

/**
 * Android Explore Map — react-native-maps + TomTom tiles.
 * Gesture-handler FlatList keeps the shop sheet scrolling instead of the map.
 */
export default function ExploreMap({ navigation, route }) {
  const mapApiRef = useRef({});
  const ctrl = useExploreMapController(navigation, route, mapApiRef);

  return (
    <ExploreMapShell
      ctrl={ctrl}
      navigation={navigation}
      FlatListComponent={FlatList}
      cardDelayPressIn={120}
      mapSurface={(
        <ExploreMapSurface
          mapApiRef={mapApiRef}
          mapRegion={ctrl.mapRegion}
          setMapRegion={ctrl.setMapRegion}
          visibleShops={ctrl.visibleShops}
          showMe={ctrl.showMe}
          savedCoord={ctrl.savedCoord}
          sheetExpanded={ctrl.sheetExpanded}
          notifyMapReady={ctrl.notifyMapReady}
          openShop={ctrl.openShop}
        />
      )}
    />
  );
}
