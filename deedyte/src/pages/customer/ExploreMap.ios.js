import { useRef } from 'react';
import { FlatList } from 'react-native';
import ExploreMapShell from './ExploreMapShell';
import ExploreMapSurface from './ExploreMapSurface';
import { useExploreMapController } from './exploreMapCommon';

/**
 * iOS Explore Map — react-native-maps (Apple Maps).
 */
export default function ExploreMap({ navigation, route }) {
  const mapApiRef = useRef({});
  const ctrl = useExploreMapController(navigation, route, mapApiRef);

  return (
    <ExploreMapShell
      ctrl={ctrl}
      navigation={navigation}
      FlatListComponent={FlatList}
      cardDelayPressIn={0}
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
