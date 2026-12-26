# Precompiled header injected into :app and its autolinked React Native codegen targets.
# Those 70+ generated .cpp files share the same heavy Fabric/Folly/JSI headers and have
# no PCH by default, which otherwise dominates cold native compile time.
function(_lunarscribe_attach_codegen_pch)
  set(_pch_headers
    "<react/renderer/components/view/ViewProps.h>"
    "<react/renderer/components/view/ConcreteViewShadowNode.h>"
    "<react/renderer/core/ConcreteComponentDescriptor.h>"
    "<react/renderer/core/EventEmitter.h>"
    "<react/renderer/core/PropsParserContext.h>"
    "<react/renderer/core/propsConversions.h>"
    "<react/renderer/graphics/Color.h>"
    "<react/renderer/graphics/Float.h>"
    "<fbjni/fbjni.h>"
    "<jsi/jsi.h>"
    "<ReactCommon/JavaTurboModule.h>"
    "<folly/dynamic.h>"
  )
  target_precompile_headers(appmodules PRIVATE ${_pch_headers})
  foreach(_lib IN LISTS AUTOLINKED_LIBRARIES)
    if(TARGET ${_lib})
      get_target_property(_type ${_lib} TYPE)
      if(NOT _type STREQUAL "INTERFACE_LIBRARY")
        target_precompile_headers(${_lib} PRIVATE ${_pch_headers})
      endif()
    endif()
  endforeach()
endfunction()

cmake_language(DEFER CALL _lunarscribe_attach_codegen_pch)
